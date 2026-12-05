import { getDb } from './db';
import { taipeiDay } from './insights';
import type { Platform } from './accounts';

// 成效報表 / 粉絲成長 for one owner over a period, plus the same-length period right before it.
const TAIPEI_OFFSET_MS = 8 * 3600_000;
const DAY_MS = 86400_000;

export type RangeKey = '7d' | '30d' | '90d' | 'month' | 'lastmonth';
export const RANGE_KEYS: RangeKey[] = ['7d', '30d', '90d', 'month', 'lastmonth'];

/** [from, to) in epoch ms for a range, in Taipei days. */
export function rangeBounds(key: RangeKey, now = Date.now()): { from: number; to: number } {
  const local = new Date(now + TAIPEI_OFFSET_MS);
  const todayStart = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - TAIPEI_OFFSET_MS;
  if (key === 'month') return { from: Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - TAIPEI_OFFSET_MS, to: now };
  if (key === 'lastmonth') {
    return { from: Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 1, 1) - TAIPEI_OFFSET_MS, to: Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - TAIPEI_OFFSET_MS };
  }
  const days = key === '7d' ? 7 : key === '30d' ? 30 : 90;
  return { from: todayStart - (days - 1) * DAY_MS, to: now };
}

export interface Totals { posts: number; interactions: number; autoReplies: number }
export interface PlatformRow { platform: Platform; posts: number; views: number; likes: number; comments: number; shares: number; saves: number }
export interface FollowerCard { accountId: number; username: string; platform: Platform; avatar: string; current: number | null; change: number | null; since: string | null; series: { day: string; followers: number }[]; statsError: string }

const OWNED_POSTS = `FROM scheduled_posts p JOIN threads_accounts a ON a.id = p.account_id LEFT JOIN post_metrics m ON m.post_id = p.id
  WHERE a.owner_id = ? AND p.status = 'posted' AND p.posted_at >= ? AND p.posted_at < ?`;

function platformRows(ownerId: string, from: number, to: number): PlatformRow[] {
  return getDb().prepare(`SELECT a.platform AS platform, COUNT(*) AS posts, COALESCE(SUM(m.views), 0) AS views, COALESCE(SUM(m.likes), 0) AS likes,
    COALESCE(SUM(m.comments), 0) AS comments, COALESCE(SUM(m.shares), 0) AS shares, COALESCE(SUM(m.saves), 0) AS saves
    ${OWNED_POSTS} GROUP BY a.platform ORDER BY a.platform DESC`).all(ownerId, from, to) as unknown as PlatformRow[];
}

function totals(ownerId: string, from: number, to: number): Totals {
  const rows = platformRows(ownerId, from, to);
  const replies = getDb().prepare(`SELECT COUNT(*) AS n FROM auto_reply_log l JOIN auto_reply_rules r ON r.id = l.rule_id JOIN threads_accounts a ON a.id = r.account_id
    WHERE a.owner_id = ? AND l.status = 'sent' AND l.created_at >= ? AND l.created_at < ?`).get(ownerId, from, to) as { n: number };
  return {
    posts: rows.reduce((n, r) => n + r.posts, 0),
    interactions: rows.reduce((n, r) => n + r.likes + r.comments + r.shares + r.saves, 0),
    autoReplies: replies.n,
  };
}

function followerCards(ownerId: string, from: number, to: number): FollowerCard[] {
  const db = getDb();
  const accounts = db.prepare('SELECT id, username, platform, avatar_url, stats_error FROM threads_accounts WHERE owner_id = ? ORDER BY platform DESC, created_at')
    .all(ownerId) as { id: number; username: string; platform: Platform; avatar_url: string; stats_error: string }[];
  const fromDay = taipeiDay(from), toDay = taipeiDay(to - 1);
  return accounts.map(a => {
    const series = db.prepare('SELECT day, followers FROM account_followers WHERE account_id = ? AND day >= ? AND day <= ? ORDER BY day')
      .all(a.id, fromDay, toDay) as { day: string; followers: number }[];
    const first = db.prepare('SELECT MIN(day) AS d FROM account_followers WHERE account_id = ?').get(a.id) as { d: string | null };
    const current = series.length ? series[series.length - 1].followers : null;
    return {
      accountId: a.id, username: a.username, platform: a.platform, avatar: a.avatar_url, statsError: a.stats_error,
      current, change: series.length ? current! - series[0].followers : null, since: first.d, series,
    };
  });
}

/** The period to compare with: a month is compared with the same days of the month before; others with the same length right before. */
function previousBounds(key: RangeKey, from: number, to: number): { prevFrom: number; prevTo: number } {
  if (key === 'month' || key === 'lastmonth') {
    const start = new Date(from + TAIPEI_OFFSET_MS);
    const prevFrom = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1) - TAIPEI_OFFSET_MS;
    return { prevFrom, prevTo: Math.min(prevFrom + (to - from), from) };
  }
  return { prevFrom: from - (to - from), prevTo: from };
}

export function buildReport(ownerId: string, key: RangeKey, now = Date.now()) {
  const { from, to } = rangeBounds(key, now);
  const { prevFrom, prevTo } = previousBounds(key, from, to);
  return {
    range: { key, from, to, prevFrom, prevTo, ongoing: to >= now - 60_000 },
    totals: totals(ownerId, from, to),
    previous: totals(ownerId, prevFrom, prevTo),
    platforms: platformRows(ownerId, from, to),
    followers: followerCards(ownerId, from, to),
    generatedAt: now,
  };
}
export type InsightsReport = ReturnType<typeof buildReport>;
