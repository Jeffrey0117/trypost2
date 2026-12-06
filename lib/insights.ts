import { getDb, logAudit } from './db';
import { getAccountToken, type AccountToken } from './accounts';
import { INSTAGRAM_GRAPH } from './instagram-oauth';

// 粉絲成長 + 成效報表 data, read from Meta and kept locally:
// - account_followers: one row per account per Taipei day (the latest reading of that day wins).
//   History only exists from the day we start recording — Meta does not give old follower counts.
// - post_metrics: views / likes / comments / shares / saves of each post WE published, refreshed for 90 days.
// Needs threads_manage_insights (Threads) and instagram_business_manage_insights (IG); without them the
// account gets a stats_error and the accounts page asks for 重新授權.
const THREADS_GRAPH = 'https://graph.threads.net/v1.0';
const TAIPEI_OFFSET_MS = 8 * 3600_000;
const DAY_MS = 86400_000;
const METRICS_WINDOW_MS = 90 * DAY_MS;
const METRICS_REFRESH_MS = 6 * 3600_000;
const METRICS_BATCH = 40;

export const taipeiDay = (ms: number) => new Date(ms + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);

const isPermissionError = (message: string) => /permission|scope|oauth|#10\b|#200|\(#3\)|not authorized/i.test(message);

async function getJson(url: URL): Promise<Record<string, unknown>> {
  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(20_000) });
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok || data.error) {
    const err = data.error as { message?: string } | undefined;
    throw new Error(err?.message || `HTTP ${res.status}`);
  }
  return data;
}

function setStatsError(accountId: number, message: string): void {
  getDb().prepare('UPDATE threads_accounts SET stats_error = ? WHERE id = ?').run(message.slice(0, 300), accountId);
}

async function readFollowers(account: AccountToken): Promise<number> {
  if (account.platform === 'instagram') {
    const url = new URL(`${INSTAGRAM_GRAPH}/me`);
    url.searchParams.set('fields', 'followers_count');
    url.searchParams.set('access_token', account.token);
    const data = await getJson(url);
    return Number(data.followers_count ?? 0);
  }
  const url = new URL(`${THREADS_GRAPH}/${account.userId}/threads_insights`);
  url.searchParams.set('metric', 'followers_count');
  url.searchParams.set('access_token', account.token);
  const data = await getJson(url);
  const row = (data.data as { total_value?: { value?: number } }[] | undefined)?.[0];
  return Number(row?.total_value?.value ?? 0);
}

/** Today's follower count for every account. Safe to run often: it overwrites today's row. */
export async function recordFollowers(now = Date.now()): Promise<void> {
  const db = getDb();
  const rows = db.prepare("SELECT id FROM threads_accounts WHERE platform <> 'youtube'").all() as { id: number }[];
  const day = taipeiDay(now);
  for (const { id } of rows) {
    const account = await getAccountToken(id);
    if ('error' in account) continue;
    try {
      const followers = await readFollowers(account);
      db.prepare(`INSERT INTO account_followers (account_id, day, followers, recorded_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(account_id, day) DO UPDATE SET followers = excluded.followers, recorded_at = excluded.recorded_at`).run(id, day, followers, now);
      db.prepare("UPDATE threads_accounts SET stats_error = '' WHERE id = ? AND stats_error <> ''").run(id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (isPermissionError(message)) setStatsError(id, message);
    }
  }
}

export interface PostNumbers { views: number; likes: number; comments: number; shares: number; saves: number }

function sumValues(data: Record<string, unknown>): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of (data.data as { name: string; values?: { value?: number }[]; total_value?: { value?: number } }[] | undefined) ?? []) {
    out.set(row.name, Number(row.total_value?.value ?? row.values?.[0]?.value ?? 0));
  }
  return out;
}

async function readPostNumbers(account: AccountToken, mediaId: string): Promise<PostNumbers> {
  if (account.platform === 'threads') {
    const url = new URL(`${THREADS_GRAPH}/${mediaId}/insights`);
    url.searchParams.set('metric', 'views,likes,replies,reposts,quotes,shares');
    url.searchParams.set('access_token', account.token);
    const m = sumValues(await getJson(url));
    return { views: m.get('views') ?? 0, likes: m.get('likes') ?? 0, comments: m.get('replies') ?? 0, shares: (m.get('reposts') ?? 0) + (m.get('quotes') ?? 0) + (m.get('shares') ?? 0), saves: 0 };
  }
  // IG: "views" is the current play/view metric; older media may only answer "reach".
  const ask = async (metric: string) => {
    const url = new URL(`${INSTAGRAM_GRAPH}/${mediaId}/insights`);
    url.searchParams.set('metric', metric);
    url.searchParams.set('access_token', account.token);
    return sumValues(await getJson(url));
  };
  let m: Map<string, number>;
  try {
    m = await ask('views,likes,comments,shares,saved');
  } catch (error) {
    if (isPermissionError(error instanceof Error ? error.message : '')) throw error;
    m = await ask('reach,likes,comments,shares,saved');
  }
  return { views: m.get('views') ?? m.get('reach') ?? 0, likes: m.get('likes') ?? 0, comments: m.get('comments') ?? 0, shares: m.get('shares') ?? 0, saves: m.get('saved') ?? 0 };
}

/** Refreshes the numbers of posts published in the last 90 days, oldest reading first, a batch at a time. */
export async function refreshPostMetrics(now = Date.now()): Promise<void> {
  const db = getDb();
  const due = db.prepare(`
    SELECT p.id, p.account_id, p.threads_id FROM scheduled_posts p
    LEFT JOIN post_metrics m ON m.post_id = p.id
    WHERE p.status = 'posted' AND p.kind = 'post' AND p.threads_id IS NOT NULL AND p.posted_at >= ?
      AND p.account_id IN (SELECT id FROM threads_accounts WHERE platform <> 'youtube')
      AND (m.fetched_at IS NULL OR m.fetched_at < ?)
    ORDER BY COALESCE(m.fetched_at, 0) LIMIT ?
  `).all(now - METRICS_WINDOW_MS, now - METRICS_REFRESH_MS, METRICS_BATCH) as { id: number; account_id: number; threads_id: string }[];
  const tokens = new Map<number, AccountToken | null>();
  const blocked = new Set<number>();
  for (const post of due) {
    if (blocked.has(post.account_id)) continue;
    if (!tokens.has(post.account_id)) {
      const t = await getAccountToken(post.account_id);
      tokens.set(post.account_id, 'error' in t ? null : t);
    }
    const account = tokens.get(post.account_id);
    if (!account) continue;
    try {
      const n = await readPostNumbers(account, post.threads_id);
      db.prepare(`INSERT INTO post_metrics (post_id, views, likes, comments, shares, saves, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(post_id) DO UPDATE SET views = excluded.views, likes = excluded.likes, comments = excluded.comments,
          shares = excluded.shares, saves = excluded.saves, fetched_at = excluded.fetched_at`)
        .run(post.id, n.views, n.likes, n.comments, n.shares, n.saves, now);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (isPermissionError(message)) { setStatsError(post.account_id, message); blocked.add(post.account_id); continue; }
      // A deleted post or a metric Meta no longer answers: remember we tried, so it does not block the queue.
      db.prepare(`INSERT INTO post_metrics (post_id, fetched_at) VALUES (?, ?) ON CONFLICT(post_id) DO UPDATE SET fetched_at = excluded.fetched_at`).run(post.id, now);
    }
  }
}

export async function refreshInsights(): Promise<void> {
  try {
    await recordFollowers();
    await refreshPostMetrics();
  } catch (error) {
    logAudit('insights_failed', error instanceof Error ? error.message : String(error));
  }
}
