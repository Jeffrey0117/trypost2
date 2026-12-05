import { getDb } from './db';

// The overview page's numbers, all scoped to one owner. Days and hours are Taipei time (fixed +08:00, no DST).
const TZ = 8 * 3600_000;
const DAY = 86400_000;

export interface Overview {
  accounts: { total: number; expired: number };
  posts: { posted: number; scheduled: number; failed: number; daily: { day: string; count: number }[]; byPlatform: { threads: number; instagram: number } };
  replies: { rules: number; replied24h: number; replied30d: number; failed30d: number; comments30d: number; daily: { day: string; count: number }[]; topRules: { id: number; username: string; platform: string; keywords: string[]; count: number }[] };
  heatmap: number[][]; // [weekday 0=Sun..6][hour 0..23] comments in the last 30 days
}

const dayKey = (ms: number) => new Date(ms + TZ).toISOString().slice(5, 10); // "12-05"

/** The last `n` Taipei days ending today, oldest first, each with a zero count. Pure, for tests. */
export function lastDays(now: number, n: number): { day: string; start: number }[] {
  const todayStart = Math.floor((now + TZ) / DAY) * DAY - TZ;
  return Array.from({ length: n }, (_, i) => { const start = todayStart - (n - 1 - i) * DAY; return { day: dayKey(start), start }; });
}

/** Bucket timestamps into those days. Pure, for tests. */
export function countByDay(times: number[], now: number, n: number): { day: string; count: number }[] {
  const days = lastDays(now, n);
  const first = days[0].start;
  const counts = new Array(n).fill(0);
  for (const t of times) { const i = Math.floor((t - first) / DAY); if (i >= 0 && i < n) counts[i] += 1; }
  return days.map((d, i) => ({ day: d.day, count: counts[i] }));
}

/** weekday × hour (Taipei). Pure, for tests. */
export function heatmapOf(times: number[]): number[][] {
  const grid = Array.from({ length: 7 }, () => new Array(24).fill(0));
  for (const t of times) { const d = new Date(t + TZ); grid[d.getUTCDay()][d.getUTCHours()] += 1; }
  return grid;
}

export function ownerOverview(ownerId: string, now = Date.now()): Overview {
  const db = getDb();
  const since30 = now - 30 * DAY;
  const accountRows = db.prepare('SELECT id, expires_at FROM threads_accounts WHERE owner_id = ?').all(ownerId) as { id: number; expires_at: number | null }[];
  const ids = accountRows.map(a => a.id);
  const inIds = ids.length ? `(${ids.map(() => '?').join(',')})` : '(NULL)';

  const count = (sql: string, ...args: unknown[]) => (db.prepare(sql).get(...(args as never[])) as { n: number }).n;
  const posted = count(`SELECT COUNT(*) n FROM scheduled_posts WHERE status = 'posted' AND account_id IN ${inIds}`, ...ids);
  const scheduled = count(`SELECT COUNT(*) n FROM scheduled_posts WHERE status IN ('scheduled','publishing') AND account_id IN ${inIds}`, ...ids);
  const failed = count(`SELECT COUNT(*) n FROM scheduled_posts WHERE status IN ('failed','unknown') AND account_id IN ${inIds}`, ...ids);
  const postedRows = db.prepare(`SELECT p.posted_at t, a.platform FROM scheduled_posts p JOIN threads_accounts a ON a.id = p.account_id
    WHERE p.status = 'posted' AND p.posted_at >= ? AND a.owner_id = ?`).all(since30, ownerId) as { t: number; platform: string }[];

  const replyRows = db.prepare(`SELECT l.created_at t, l.status, l.rule_id FROM auto_reply_log l JOIN auto_reply_rules r ON r.id = l.rule_id
    WHERE r.owner_id = ? AND l.created_at >= ? AND l.status != 'skipped'`).all(ownerId, since30) as { t: number; status: string; rule_id: number }[];
  const sent = replyRows.filter(r => r.status === 'sent' || r.status === 'partial');
  const perRule = new Map<number, number>();
  for (const r of sent) perRule.set(r.rule_id, (perRule.get(r.rule_id) ?? 0) + 1);
  const ruleRows = db.prepare(`SELECT r.id, r.keywords, a.username, a.platform FROM auto_reply_rules r JOIN threads_accounts a ON a.id = r.account_id WHERE r.owner_id = ?`)
    .all(ownerId) as { id: number; keywords: string; username: string; platform: string }[];
  const topRules = ruleRows.map(r => ({ id: r.id, username: r.username, platform: r.platform, keywords: (() => { try { return JSON.parse(r.keywords) as string[]; } catch { return []; } })(), count: perRule.get(r.id) ?? 0 }))
    .filter(r => r.count > 0).sort((a, b) => b.count - a.count).slice(0, 5);
  const commentTimes = (db.prepare(`SELECT commented_at t FROM seen_comments WHERE commented_at >= ? AND account_id IN ${inIds}`).all(since30, ...ids) as { t: number }[]).map(r => r.t);

  return {
    accounts: { total: accountRows.length, expired: accountRows.filter(a => a.expires_at !== null && a.expires_at <= now).length },
    posts: {
      posted, scheduled, failed,
      daily: countByDay(postedRows.map(r => r.t), now, 30),
      byPlatform: { threads: postedRows.filter(r => r.platform === 'threads').length, instagram: postedRows.filter(r => r.platform === 'instagram').length },
    },
    replies: {
      rules: count('SELECT COUNT(*) n FROM auto_reply_rules WHERE owner_id = ? AND enabled = 1', ownerId),
      replied24h: sent.filter(r => r.t >= now - DAY).length,
      replied30d: sent.length,
      failed30d: replyRows.filter(r => r.status === 'failed').length,
      comments30d: commentTimes.length,
      daily: countByDay(sent.map(r => r.t), now, 30),
      topRules,
    },
    heatmap: heatmapOf(commentTimes),
  };
}
