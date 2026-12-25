import { and, asc, count, desc, eq, gte, lt, lte, min, notInArray, sql } from 'drizzle-orm';
import { getOrm } from './db';
import { accountFollowers as f, autoReplyLog as log, autoReplyRules as r, postMetrics as m, scheduledPosts as p, threadsAccounts as a } from './schema';
import { taipeiDay } from './insights';
import type { Platform } from './accounts';
import { SCRIPT_PLATFORMS } from './script-platforms';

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

/** A column added up over the group; 0 when no post has numbers yet. Totals come back as BigInt, so mapWith(Number). */
const total = (column: typeof m.views) => sql<number>`COALESCE(SUM(${column}), 0)`.mapWith(Number);

function platformRows(ownerId: string, from: number, to: number): PlatformRow[] {
  return getOrm().select({
    platform: a.platform, posts: count(), views: total(m.views), likes: total(m.likes), comments: total(m.comments), shares: total(m.shares), saves: total(m.saves),
  }).from(p).innerJoin(a, eq(a.id, p.accountId)).leftJoin(m, eq(m.postId, p.id))
    .where(and(eq(a.ownerId, ownerId), eq(p.status, 'posted'), gte(p.postedAt, from), lt(p.postedAt, to)))
    .groupBy(a.platform)
    .orderBy(desc(a.platform))
    .all();
}

function totals(ownerId: string, from: number, to: number): Totals {
  const rows = platformRows(ownerId, from, to);
  const replies = getOrm().select({ n: count() }).from(log).innerJoin(r, eq(r.id, log.ruleId)).innerJoin(a, eq(a.id, r.accountId))
    .where(and(eq(a.ownerId, ownerId), eq(log.status, 'sent'), gte(log.createdAt, from), lt(log.createdAt, to))).get() ?? { n: 0 };
  return {
    posts: rows.reduce((n, r) => n + r.posts, 0),
    interactions: rows.reduce((n, r) => n + r.likes + r.comments + r.shares + r.saves, 0),
    autoReplies: replies.n,
  };
}

export interface TopPost { id: number; platform: Platform; username: string; text: string; url: string | null; views: number; likes: number; comments: number; shares: number; reposted: boolean }

/** 表現最好的: this period's posts with numbers, most views first. */
function topPosts(ownerId: string, from: number, to: number, limit = 5): TopPost[] {
  return getOrm().select({
    id: p.id, platform: a.platform, username: a.username, text: p.text, url: p.threadsUrl,
    views: m.views, likes: m.likes, comments: m.comments, shares: m.shares, repostedAt: p.repostedAt,
  }).from(p).innerJoin(a, eq(a.id, p.accountId)).innerJoin(m, eq(m.postId, p.id))
    .where(and(eq(a.ownerId, ownerId), eq(p.status, 'posted'), gte(p.postedAt, from), lt(p.postedAt, to)))
    .orderBy(desc(m.views), desc(sql`${m.likes} + ${m.comments} + ${m.shares}`))
    .limit(limit)
    .all()
    .filter(r => r.views + r.likes + r.comments + r.shares > 0)
    .map(({ repostedAt, ...r }) => ({ ...r, text: r.text.slice(0, 120), reposted: repostedAt !== null }));
}

function followerCards(ownerId: string, from: number, to: number): FollowerCard[] {
  const orm = getOrm();
  const accounts = orm.select({ id: a.id, username: a.username, platform: a.platform, avatar_url: a.avatarUrl, stats_error: a.statsError }).from(a)
    // 腳本發文 accounts have no numbers to read
    .where(and(eq(a.ownerId, ownerId), notInArray(a.platform, [...SCRIPT_PLATFORMS]))).orderBy(desc(a.platform), asc(a.createdAt)).all();
  const fromDay = taipeiDay(from), toDay = taipeiDay(to - 1);
  return accounts.map(a => {
    const series = orm.select({ day: f.day, followers: f.followers }).from(f)
      .where(and(eq(f.accountId, a.id), gte(f.day, fromDay), lte(f.day, toDay))).orderBy(asc(f.day)).all();
    const first = orm.select({ d: min(f.day) }).from(f).where(eq(f.accountId, a.id)).get() ?? { d: null };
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
    topPosts: topPosts(ownerId, from, to),
    followers: followerCards(ownerId, from, to),
    generatedAt: now,
  };
}
export type InsightsReport = ReturnType<typeof buildReport>;
