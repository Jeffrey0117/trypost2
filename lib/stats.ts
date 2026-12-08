import { and, count, eq, gte, inArray, ne, type SQL } from 'drizzle-orm';
import { getOrm } from './db';
import { autoReplyLog as log, autoReplyRules as r, scheduledPosts as p, seenComments, threadsAccounts as a } from './schema';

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
  const orm = getOrm();
  const since30 = now - 30 * DAY;
  const accountRows = orm.select({ id: a.id, expires_at: a.expiresAt }).from(a).where(eq(a.ownerId, ownerId)).all();
  // inArray with an empty list matches nothing, like the old "IN (NULL)"
  const mine = inArray(p.accountId, accountRows.map(x => x.id));

  const postsWhere = (where: SQL | undefined) => orm.select({ n: count() }).from(p).where(and(mine, where)).get()?.n ?? 0;
  const posted = postsWhere(eq(p.status, 'posted'));
  const scheduled = postsWhere(inArray(p.status, ['scheduled', 'publishing']));
  const failed = postsWhere(inArray(p.status, ['failed', 'unknown']));
  const postedRows = orm.select({ t: p.postedAt, platform: a.platform }).from(p).innerJoin(a, eq(a.id, p.accountId))
    .where(and(eq(p.status, 'posted'), gte(p.postedAt, since30), eq(a.ownerId, ownerId))).all();

  const replyRows = orm.select({ t: log.createdAt, status: log.status, rule_id: log.ruleId }).from(log).innerJoin(r, eq(r.id, log.ruleId))
    .where(and(eq(r.ownerId, ownerId), gte(log.createdAt, since30), ne(log.status, 'skipped'))).all();
  const sent = replyRows.filter(x => x.status === 'sent' || x.status === 'partial');
  const perRule = new Map<number, number>();
  for (const x of sent) perRule.set(x.rule_id, (perRule.get(x.rule_id) ?? 0) + 1);
  const ruleRows = orm.select({ id: r.id, keywords: r.keywords, username: a.username, platform: a.platform }).from(r).innerJoin(a, eq(a.id, r.accountId))
    .where(eq(r.ownerId, ownerId)).all();
  const topRules = ruleRows.map(x => ({ id: x.id, username: x.username, platform: x.platform, keywords: x.keywords, count: perRule.get(x.id) ?? 0 }))
    .filter(x => x.count > 0).sort((x, y) => y.count - x.count).slice(0, 5);
  const commentTimes = orm.select({ t: seenComments.commentedAt }).from(seenComments)
    .where(and(gte(seenComments.commentedAt, since30), inArray(seenComments.accountId, accountRows.map(x => x.id)))).all().map(x => x.t);
  const rulesOn = orm.select({ n: count() }).from(r).where(and(eq(r.ownerId, ownerId), eq(r.enabled, true))).get()?.n ?? 0;

  return {
    accounts: { total: accountRows.length, expired: accountRows.filter(x => x.expires_at !== null && x.expires_at <= now).length },
    posts: {
      posted, scheduled, failed,
      daily: countByDay(postedRows.map(x => x.t ?? 0), now, 30),
      byPlatform: { threads: postedRows.filter(x => x.platform === 'threads').length, instagram: postedRows.filter(x => x.platform === 'instagram').length },
    },
    replies: {
      rules: rulesOn,
      replied24h: sent.filter(x => x.t >= now - DAY).length,
      replied30d: sent.length,
      failed30d: replyRows.filter(x => x.status === 'failed').length,
      comments30d: commentTimes.length,
      daily: countByDay(sent.map(x => x.t), now, 30),
      topRules,
    },
    heatmap: heatmapOf(commentTimes),
  };
}
