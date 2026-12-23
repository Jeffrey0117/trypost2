import { and, asc, eq, gte, inArray, max, or, sql } from 'drizzle-orm';
import { getOrm } from './db';
import { libraryRefill, scheduledPosts as p, threadsAccounts as a } from './schema';
import { layoutCapped, dayStart, type Rule } from './queue-cap';
import { layoutByGap, nextSlotAfter, parseSlots, skipQuiet } from './slot-times';

export { DEFAULT_SLOTS, nextSlotAfter, parseSlots } from './slot-times';

// Where 「加入排程」 posts go. Each account has one of two rules:
//  - 發文時段 (queue_gap = 0): a few fixed times a day; a new post takes the first one after the last queued post.
//  - 每隔 N 分鐘 (queue_gap = N): a new post goes N minutes after the account's last scheduled post, skipping the
//    quiet hours. Taipei has no daylight saving, so a fixed +08:00 offset is exact.
const LEAD_MS = 5 * 60_000;

/** Pure core: next slot after max(now + lead, latest already-scheduled post of the account). */
export function pickNextSlot(now: number, latestScheduled: number | null, slotMinutes: number[]): number {
  const floor = Math.max(now + LEAD_MS, latestScheduled ?? 0);
  return nextSlotAfter(floor, slotMinutes);
}

function accountRule(accountId: number): Rule {
  const row = getOrm().select({ slots: a.postSlots, gap: a.queueGap, quietStart: a.quietStart, quietEnd: a.quietEnd }).from(a).where(eq(a.id, accountId)).get();
  return { slots: parseSlots(row?.slots ?? ''), gap: row?.gap ?? 0, quietStart: row?.quietStart ?? 60, quietEnd: row?.quietEnd ?? 480 };
}

const waiting = inArray(p.status, ['scheduled', 'publishing']);

/** The latest time among the account's posts that match `where`, or null if none. */
function latest(column: typeof p.scheduledAt | typeof p.postedAt, ...where: Parameters<typeof and>): number | null {
  return getOrm().select({ t: max(column) }).from(p).where(and(...where)).get()?.t ?? null;
}

/** 每隔 N: N after the last scheduled post (any kind), or after the last one that went out; never sooner than now + lead. */
function nextByGapForAccount(accountId: number, rule: Rule, now: number): number {
  const pending = latest(p.scheduledAt, eq(p.accountId, accountId), waiting);
  const last = pending ?? latest(p.postedAt, eq(p.accountId, accountId), eq(p.status, 'posted'));
  const at = last === null ? now + LEAD_MS : Math.max(last + rule.gap * 60_000, now + LEAD_MS);
  return skipQuiet(at, rule.quietStart, rule.quietEnd);
}

/** `slots` given (e.g. by the API) wins; otherwise the account's own rule. */
export function nextSlotForAccount(accountId: number, slots?: unknown, now = Date.now()): number {
  if (slots === undefined || slots === null || slots === '') return nextQueueSlot(accountId, now);
  return pickNextSlot(now, latest(p.scheduledAt, eq(p.accountId, accountId), waiting), parseSlots(slots));
}

/** Where a new 排隊中 post goes under the account's rule. */
export function nextQueueSlot(accountId: number, now = Date.now()): number {
  const rule = accountRule(accountId);
  if (rule.gap > 0) return nextByGapForAccount(accountId, rule, now);
  return pickNextSlot(now, latest(p.scheduledAt, eq(p.accountId, accountId), eq(p.queued, 1), waiting), rule.slots);
}

/** Times of the account's posts from yesterday on that keep their place: sent, going out, or at a fixed time. */
function takenTimes(accountId: number, now: number): number[] {
  const when = sql<number>`COALESCE(${p.postedAt}, ${p.scheduledAt})`.mapWith(Number);
  return getOrm().select({ at: when }).from(p).where(and(
    eq(p.accountId, accountId), eq(p.kind, 'post'), gte(when, dayStart(now) - 86400_000),
    or(inArray(p.status, ['posted', 'publishing', 'unknown']), and(eq(p.status, 'scheduled'), eq(p.queued, 0))),
  )).all().map(r => r.at);
}

/** The next free times for posts from the 內容庫: behind the queue, at most `cap` a day (hand-made posts included).
 *  Unlike 加入排程, a fixed post weeks away does not push them behind it — they go around it. */
export function nextLibraryTimes(accountId: number, count: number, cap: number, now = Date.now()): number[] {
  const queued = getOrm().select({ at: p.scheduledAt }).from(p)
    .where(and(eq(p.accountId, accountId), eq(p.queued, 1), eq(p.status, 'scheduled'))).orderBy(asc(p.scheduledAt)).all().map(r => r.at);
  return layoutCapped({ rule: accountRule(accountId), cap, taken: takenTimes(accountId, now) }, count, now + LEAD_MS, queued[queued.length - 1] ?? null, queued);
}

/** Some day already has more posts lined up than `cap`. */
export function queueOverCap(accountId: number, cap: number, now = Date.now()): boolean {
  const queued = getOrm().select({ at: p.scheduledAt }).from(p).where(and(eq(p.accountId, accountId), eq(p.queued, 1), eq(p.status, 'scheduled'))).all();
  const perDay = new Map<number, number>();
  for (const at of [...queued.map(r => r.at), ...takenTimes(accountId, now)]) perDay.set(dayStart(at), (perDay.get(dayStart(at)) ?? 0) + 1);
  return queued.some(r => (perDay.get(dayStart(r.at)) ?? 0) > cap);
}

/** 每天最多幾篇, while the account's 自動補貨 is on; null = no cap. */
function dailyCap(accountId: number): number | null {
  const row = getOrm().select({ enabled: libraryRefill.enabled, perDay: libraryRefill.perDay }).from(libraryRefill).where(eq(libraryRefill.accountId, accountId)).get();
  return row?.enabled ? row.perDay : null;
}

/** Lays the account's 排隊中 posts out again in their order (after a rule change or a removal).
 *  startAt: where the first one may go (每隔 N: the freed slot of a removed post, so the rest close the gap). */
export function reflowQueue(accountId: number, now = Date.now(), startAt?: number, byWritten = false): number {
  const orm = getOrm();
  const rule = accountRule(accountId);
  const inQueue = and(eq(p.accountId, accountId), eq(p.queued, 1));
  // byWritten (重排): the line is the order the posts were written in, whatever times they had before.
  const rows = orm.select({ id: p.id, scheduledAt: p.scheduledAt }).from(p).where(and(inQueue, eq(p.status, 'scheduled')))
    .orderBy(byWritten ? asc(p.createdAt) : asc(p.scheduledAt), asc(p.id)).all();
  if (rows.length === 0) return 0;
  const busy = latest(p.scheduledAt, inQueue, eq(p.status, 'publishing'));
  const moveTo = (id: number, at: number) => orm.update(p).set({ scheduledAt: at }).where(and(eq(p.id, id), eq(p.status, 'scheduled'))).run();
  const cap = dailyCap(accountId);
  if (cap !== null) {
    // 每隔 N keeps the line's start (or the freed slot); daily slots start from the next one, as below
    const first = rule.gap > 0 ? Math.min(startAt ?? Infinity, ...rows.map(r => r.scheduledAt)) : 0;
    const times = layoutCapped({ rule, cap, taken: takenTimes(accountId, now) }, rows.length, Math.max(first, now + LEAD_MS));
    rows.forEach((row, i) => moveTo(row.id, times[i]));
    return rows.length;
  }
  if (rule.gap > 0) {
    const earliest = Math.min(...rows.map(r => r.scheduledAt));
    const first = Math.min(startAt ?? earliest, earliest);
    const floor = Math.max(now + LEAD_MS, busy === null ? 0 : busy + rule.gap * 60_000);
    const times = layoutByGap(Math.max(first, floor), rows.length, rule.gap, rule.quietStart, rule.quietEnd);
    rows.forEach((row, i) => moveTo(row.id, times[i]));
    return rows.length;
  }
  let after = Math.max(now + LEAD_MS, busy ?? 0);
  for (const row of rows) {
    const at = nextSlotAfter(after, rule.slots);
    moveTo(row.id, at);
    after = at;
  }
  return rows.length;
}
