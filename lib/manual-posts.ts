import { getDb, getSetting, logAudit } from './db';
import { getAccountToken } from './accounts';
import { publicImageUrl } from './media';

const THREADS_API_BASE = 'https://graph.threads.net/v1.0';
export const MAX_POST_LENGTH = 500;
const STALE_PUBLISHING_MS = 10 * 60 * 1000;

export type ScheduledPostStatus = 'scheduled' | 'publishing' | 'posted' | 'failed' | 'unknown' | 'cancelled';

export interface ScheduledPost {
  id: number;
  account_id: number;
  username: string | null;
  text: string;
  media: string[];
  scheduled_at: number;
  status: ScheduledPostStatus;
  threads_url: string | null;
  error: string | null;
  created_at: number;
  posted_at: number | null;
}

export function validatePostInput(input: { accountId: unknown; text: unknown; scheduledAt: unknown; hasMedia?: boolean }): { accountId: number; text: string; scheduledAt: number | null } | { error: string } {
  const accountId = Number(input.accountId);
  if (!Number.isInteger(accountId) || accountId <= 0) return { error: '請選一個帳號' };
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text && !input.hasMedia) return { error: '內容不能空白' };
  if ([...text].length > MAX_POST_LENGTH) return { error: `Threads 一篇最多 ${MAX_POST_LENGTH} 字` };
  if (input.scheduledAt === null || input.scheduledAt === undefined || input.scheduledAt === '') return { accountId, text, scheduledAt: null };
  const scheduledAt = Number(input.scheduledAt);
  if (!Number.isFinite(scheduledAt)) return { error: '時間格式不對' };
  if (scheduledAt < Date.now() - 60_000) return { error: '排程時間已經過了' };
  return { accountId, text, scheduledAt };
}

// Every function taking ownerId only touches posts whose account belongs to that owner.
const OWNED = 'account_id IN (SELECT id FROM threads_accounts WHERE owner_id = ?)';

export function createScheduledPost(ownerId: string, accountId: number, text: string, scheduledAt: number, media: string[] = []): number {
  const db = getDb();
  const owned = db.prepare('SELECT 1 FROM threads_accounts WHERE id = ? AND owner_id = ?').get(accountId, ownerId);
  if (!owned) throw new Error('找不到這個帳號');
  const result = db.prepare('INSERT INTO scheduled_posts (account_id, text, media, scheduled_at, status, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(accountId, text, JSON.stringify(media), scheduledAt, 'scheduled', Date.now());
  return Number(result.lastInsertRowid);
}

export function listScheduledPosts(ownerId: string, limit = 200): ScheduledPost[] {
  const rows = getDb().prepare(`
    SELECT p.id, p.account_id, a.username, p.text, p.media, p.scheduled_at, p.status, p.threads_url, p.error, p.created_at, p.posted_at
    FROM scheduled_posts p JOIN threads_accounts a ON a.id = p.account_id
    WHERE p.status <> 'cancelled' AND a.owner_id = ?
    ORDER BY CASE WHEN p.status IN ('scheduled', 'publishing') THEN 0 ELSE 1 END, p.scheduled_at DESC
    LIMIT ?
  `).all(ownerId, limit) as unknown as (Omit<ScheduledPost, 'media'> & { media: string })[];
  return rows.map(row => ({ ...row, media: parseMedia(row.media) }));
}

function parseMedia(value: string | null): string[] {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function ownedPostHasMedia(ownerId: string, id: number): boolean {
  const row = getDb().prepare(`SELECT media FROM scheduled_posts WHERE id = ? AND ${OWNED}`).get(id, ownerId) as { media: string } | undefined;
  return Boolean(row && parseMedia(row.media).length);
}

export function getOwnedPosts(ownerId: string, ids: number[]): { id: number; status: string; error: string | null; threads_url: string | null }[] {
  if (ids.length === 0) return [];
  return getDb().prepare(`SELECT id, status, error, threads_url FROM scheduled_posts WHERE id IN (${ids.map(() => '?').join(',')}) AND ${OWNED}`)
    .all(...ids, ownerId) as unknown as { id: number; status: string; error: string | null; threads_url: string | null }[];
}

/** Removes a post that has not gone out. Posted ones stay as history. */
export function cancelScheduledPost(ownerId: string, id: number): boolean {
  const result = getDb().prepare(`UPDATE scheduled_posts SET status = 'cancelled' WHERE id = ? AND status IN ('scheduled', 'failed') AND ${OWNED}`).run(id, ownerId);
  return result.changes > 0;
}

export function updateScheduledPost(ownerId: string, id: number, text: string, scheduledAt: number): boolean {
  const result = getDb().prepare(`UPDATE scheduled_posts SET text = ?, scheduled_at = ?, status = 'scheduled', error = NULL WHERE id = ? AND status IN ('scheduled', 'failed') AND ${OWNED}`)
    .run(text, scheduledAt, id, ownerId);
  return result.changes > 0;
}

async function threadsCall(url: URL, method: 'GET' | 'POST'): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url.toString(), { method });
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  return { ok: res.ok, data };
}

function apiError(data: Record<string, unknown>, fallback: string): string {
  const err = data.error as { message?: string } | undefined;
  return err?.message || fallback;
}

type PublishOutcome = { posted: true; threadsId: string; url: string } | { posted: false; error: string; uncertain: boolean };

const CONTAINER_POLL_MS = 3000;
const CONTAINER_TIMEOUT_MS = 90_000;

async function createContainer(userId: string, token: string, params: Record<string, string>): Promise<{ id: string } | { error: string }> {
  const url = new URL(`${THREADS_API_BASE}/${userId}/threads`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set('access_token', token);
  const created = await threadsCall(url, 'POST');
  if (!created.ok || typeof created.data.id !== 'string') return { error: apiError(created.data, '建立貼文失敗') };
  return { id: created.data.id };
}

/** Image containers are processed asynchronously by Meta; publishing before FINISHED fails. */
async function waitUntilReady(containerId: string, token: string): Promise<string | null> {
  const deadline = Date.now() + CONTAINER_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const url = new URL(`${THREADS_API_BASE}/${containerId}`);
    url.searchParams.set('fields', 'status,error_message');
    url.searchParams.set('access_token', token);
    const { data } = await threadsCall(url, 'GET');
    if (data.status === 'FINISHED') return null;
    if (data.status === 'ERROR' || data.status === 'EXPIRED') return `Threads 處理圖片失敗：${String(data.error_message || data.status)}`;
    await new Promise(resolve => setTimeout(resolve, CONTAINER_POLL_MS));
  }
  return 'Threads 處理圖片太久，請稍後重新發';
}

async function buildContainer(userId: string, token: string, text: string, media: string[]): Promise<{ id: string } | { error: string }> {
  const caption: Record<string, string> = text ? { text } : {};
  if (media.length === 0) return createContainer(userId, token, { media_type: 'TEXT', ...caption });
  if (media.length === 1) {
    const single = await createContainer(userId, token, { media_type: 'IMAGE', image_url: publicImageUrl(media[0]), ...caption });
    if ('error' in single) return single;
    const problem = await waitUntilReady(single.id, token);
    return problem ? { error: problem } : single;
  }
  const children: string[] = [];
  for (const name of media) {
    const child = await createContainer(userId, token, { media_type: 'IMAGE', image_url: publicImageUrl(name), is_carousel_item: 'true' });
    if ('error' in child) return child;
    children.push(child.id);
  }
  for (const id of children) {
    const problem = await waitUntilReady(id, token);
    if (problem) return { error: problem };
  }
  const carousel = await createContainer(userId, token, { media_type: 'CAROUSEL', children: children.join(','), ...caption });
  if ('error' in carousel) return carousel;
  const problem = await waitUntilReady(carousel.id, token);
  return problem ? { error: problem } : carousel;
}

async function publishPost(accountId: number, text: string, media: string[]): Promise<PublishOutcome> {
  const account = await getAccountToken(accountId);
  if ('error' in account) return { posted: false, error: account.error, uncertain: false };

  const created = await buildContainer(account.threadsUserId, account.token, text, media);
  if ('error' in created) return { posted: false, error: created.error, uncertain: false };

  const publish = new URL(`${THREADS_API_BASE}/${account.threadsUserId}/threads_publish`);
  publish.searchParams.set('creation_id', created.id);
  publish.searchParams.set('access_token', account.token);
  let published: { ok: boolean; data: Record<string, unknown> };
  try {
    published = await threadsCall(publish, 'POST');
  } catch (error) {
    // Meta may have accepted the publish before the connection dropped; never resend blindly.
    return { posted: false, error: error instanceof Error ? error.message : '連線中斷', uncertain: true };
  }
  if (!published.ok || typeof published.data.id !== 'string') return { posted: false, error: apiError(published.data, '發佈失敗'), uncertain: false };

  const threadsId = published.data.id;
  const fallbackUrl = `https://www.threads.net/@${account.username}/post/${threadsId}`;
  try {
    const verify = new URL(`${THREADS_API_BASE}/${threadsId}`);
    verify.searchParams.set('fields', 'permalink');
    verify.searchParams.set('access_token', account.token);
    const read = await threadsCall(verify, 'GET');
    return { posted: true, threadsId, url: typeof read.data.permalink === 'string' ? read.data.permalink : fallbackUrl };
  } catch {
    return { posted: true, threadsId, url: fallbackUrl };
  }
}

async function publishOne(id: number): Promise<void> {
  const db = getDb();
  const claimed = db.prepare("UPDATE scheduled_posts SET status = 'publishing', attempted_at = ? WHERE id = ? AND status = 'scheduled'").run(Date.now(), id);
  if (claimed.changes === 0) return;
  const row = db.prepare('SELECT account_id, text, media FROM scheduled_posts WHERE id = ?').get(id) as { account_id: number; text: string; media: string };

  let outcome: PublishOutcome;
  try {
    outcome = await publishPost(row.account_id, row.text, parseMedia(row.media));
  } catch (error) {
    outcome = { posted: false, error: error instanceof Error ? error.message : '發文時出錯', uncertain: false };
  }

  if (outcome.posted) {
    db.prepare("UPDATE scheduled_posts SET status = 'posted', threads_id = ?, threads_url = ?, posted_at = ?, error = NULL WHERE id = ?")
      .run(outcome.threadsId, outcome.url, Date.now(), id);
    logAudit('manual_post_published', `id=${id}`);
    return;
  }
  const status = outcome.uncertain ? 'unknown' : 'failed';
  db.prepare('UPDATE scheduled_posts SET status = ?, error = ? WHERE id = ?').run(status, outcome.error, id);
  logAudit('manual_post_failed', `id=${id} ${status}`);
}

let running = false;

/** Publishes every scheduled post that is due. Safe to call often; one pass at a time. */
export async function publishDuePosts(onlyId?: number): Promise<void> {
  if (running && onlyId === undefined) return;
  if (getSetting('kill_switch') === 'true') return;
  running = onlyId === undefined ? true : running;
  try {
    const db = getDb();
    // A crash mid-publish leaves the row in 'publishing'; we cannot know if it went out, so flag it instead of resending.
    db.prepare("UPDATE scheduled_posts SET status = 'unknown', error = '發文中途中斷，請到 Threads 確認有沒有發出' WHERE status = 'publishing' AND attempted_at < ?")
      .run(Date.now() - STALE_PUBLISHING_MS);
    const due = onlyId !== undefined
      ? db.prepare("SELECT id FROM scheduled_posts WHERE id = ? AND status = 'scheduled'").all(onlyId) as { id: number }[]
      : db.prepare("SELECT id FROM scheduled_posts WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at LIMIT 20").all(Date.now()) as { id: number }[];
    for (const { id } of due) await publishOne(id);
  } finally {
    if (onlyId === undefined) running = false;
  }
}
