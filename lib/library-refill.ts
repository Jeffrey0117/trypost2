import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { getDb, getOrm, getSetting, logAudit } from './db';
import { libraryItems as i, libraryRefill as r, scheduledPosts as p, threadsAccounts as a } from './schema';
import { createScheduledPost, validatePostInput } from './manual-posts';
import { nextLibraryTimes, queueOverCap, reflowQueue } from './slots';
import { MAX_SLOTS } from './slot-times';
import { pullOutdated } from './library';
import { pickNext, seriesHeads, type Recent } from './library-pick';
import { notifyOwner } from './push';

// 自動補貨: keeps an account's queue filled two days ahead from the 內容庫. Off until switched on per account.

export const MAX_PER_DAY = MAX_SLOTS;
const AHEAD_MS = 48 * 3600_000;
const STOP_AFTER_FAILURES = 3;

export interface RefillSetting { account_id: number; enabled: boolean; per_day: number; note: string; waiting: number; queued: number }

export function listRefill(ownerId: string): RefillSetting[] {
  const orm = getOrm();
  return orm.select({ id: a.id, enabled: r.enabled, perDay: r.perDay, note: r.note }).from(a).leftJoin(r, eq(r.accountId, a.id))
    .where(and(eq(a.ownerId, ownerId), inArray(a.platform, ['threads', 'instagram']))).all()
    .map(row => {
      const n = orm.select({
        waiting: sql<number>`COALESCE(SUM(${i.postId} IS NULL AND ${i.status} = 'ready'), 0)`.mapWith(Number),
        queued: sql<number>`COALESCE(SUM(${p.status} = 'scheduled'), 0)`.mapWith(Number),
      }).from(i).leftJoin(p, eq(p.id, i.postId)).where(eq(i.accountId, row.id)).get();
      return { account_id: row.id, enabled: row.enabled ?? false, per_day: row.perDay ?? MAX_PER_DAY, note: row.note ?? '', waiting: n?.waiting ?? 0, queued: n?.queued ?? 0 };
    });
}

export function setRefill(ownerId: string, accountId: number, patch: { enabled?: unknown; perDay?: unknown }, now = Date.now()): { ok: { added: number } } | { error: string } {
  const orm = getOrm();
  const account = orm.select({ platform: a.platform }).from(a).where(and(eq(a.id, accountId), eq(a.ownerId, ownerId))).get();
  if (!account || (account.platform !== 'threads' && account.platform !== 'instagram')) return { error: '找不到這個帳號' };
  const old = orm.select().from(r).where(eq(r.accountId, accountId)).get();
  const perDay = patch.perDay === undefined ? old?.perDay ?? MAX_PER_DAY : Number(patch.perDay);
  if (!Number.isInteger(perDay) || perDay < 1 || perDay > MAX_PER_DAY) return { error: `一天 1 到 ${MAX_PER_DAY} 篇` };
  const enabled = patch.enabled === undefined ? old?.enabled ?? false : patch.enabled === true;
  const set = { enabled, perDay, note: '', enabledSince: enabled && !old?.enabled ? now : old?.enabledSince ?? now };
  orm.insert(r).values({ accountId, ...set }).onConflictDoUpdate({ target: r.accountId, set }).run();
  logAudit('library_refill', `account=${accountId} enabled=${enabled} per_day=${perDay}`);
  // what is already queued has to fit the number too
  if (enabled && ((old?.enabled && perDay !== old.perDay) || queueOverCap(accountId, perDay, now))) reflowQueue(accountId, now);
  pullOutdated();
  return { ok: { added: enabled ? refillAccount(accountId, now) : 0 } };
}

/** The account's last library posts all failed (an expired login, a blocked account): stop before it eats the library. */
function failingSince(accountId: number, since: number): boolean {
  const last = getOrm().select({ status: p.status }).from(p).innerJoin(i, eq(i.postId, p.id))
    .where(and(eq(p.accountId, accountId), inArray(p.status, ['posted', 'failed', 'unknown']), gt(p.attemptedAt, since)))
    .orderBy(desc(p.attemptedAt)).limit(STOP_AFTER_FAILURES).all();
  return last.length === STOP_AFTER_FAILURES && last.every(x => x.status !== 'posted');
}

function stop(accountId: number, ownerId: string): void {
  const note = `連續 ${STOP_AFTER_FAILURES} 篇沒發成功，先停了。看一下貼文紀錄的原因，修好再打開。`;
  getOrm().update(r).set({ enabled: false, note }).where(eq(r.accountId, accountId)).run();
  logAudit('library_refill_stopped', `account=${accountId}`);
  void notifyOwner(ownerId, { title: '自動補貨停了', body: note });
}

/** The posts right before the next one, newest first. Hand-made ones have no tags and separate two topics by themselves. */
function recentPosts(accountId: number): Recent[] {
  return getOrm().select({ topic: i.topic, strategies: i.strategies, series: i.series, media: p.media }).from(p).leftJoin(i, eq(i.postId, p.id))
    .where(and(eq(p.accountId, accountId), inArray(p.status, ['scheduled', 'publishing', 'posted']), sql`(${p.queued} = 1 OR ${p.status} <> 'scheduled')`))
    .orderBy(desc(p.scheduledAt)).limit(3).all()
    .map(x => ({ topic: x.topic ?? '', strategies: x.strategies ?? [], series: x.series ?? '', hasImage: x.media.length > 0 }));
}

/** Fills the account's next two days. Returns how many posts it moved into the queue. */
export function refillAccount(accountId: number, now = Date.now()): number {
  // while everything is stopped, times would pass and pile up into one burst afterwards
  if (getSetting('kill_switch') === 'true') return 0;
  const orm = getOrm();
  const setting = orm.select({ enabled: r.enabled, perDay: r.perDay, since: r.enabledSince, owner: a.ownerId, platform: a.platform })
    .from(r).innerJoin(a, eq(a.id, r.accountId)).where(eq(r.accountId, accountId)).get();
  if (!setting?.enabled) return 0;
  if (failingSince(accountId, setting.since)) { stop(accountId, setting.owner); return 0; }

  let waiting = orm.select().from(i).where(and(eq(i.accountId, accountId), isNull(i.postId))).all().map(x => ({ ...x, hasImage: x.media.length > 0 }));
  let recent = recentPosts(accountId);
  let added = 0;
  while (waiting.length) {
    const [at] = nextLibraryTimes(accountId, 1, setting.perDay, now);
    if (at > now + AHEAD_MS) break;
    const next = pickNext(waiting.filter(x => x.status === 'ready'), recent, at, seriesHeads(waiting));
    if (!next) break;
    const input = validatePostInput({ accountId, text: next.text, scheduledAt: at, platform: setting.platform, mediaCount: next.media.length });
    if ('error' in input) {
      orm.update(i).set({ status: 'hold', problem: input.error, updatedAt: now }).where(eq(i.id, next.id)).run();
      waiting = waiting.map(x => (x.id === next.id ? { ...x, status: 'hold' as const } : x));
      continue;
    }
    // both or neither: a post in the queue whose item still says 可發 would go out twice
    const db = getDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      const postId = createScheduledPost(setting.owner, accountId, input.text, at, next.media, 'post', true, next.replies);
      // a deploy runs the old and the new server side by side for a moment: only one of them gets the post
      const mine = orm.update(i).set({ postId, updatedAt: now }).where(and(eq(i.id, next.id), isNull(i.postId))).run();
      if (Number(mine.changes) === 0) { db.exec('ROLLBACK'); break; }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    waiting = waiting.filter(x => x.id !== next.id);
    recent = [next, ...recent].slice(0, 3);
    added++;
  }
  if (added) logAudit('library_refilled', `account=${accountId} added=${added}`);
  return added;
}

/** Every account that has it on; one account's trouble does not stop the others. */
export function refillAll(now = Date.now()): void {
  pullOutdated();
  for (const { id } of getOrm().select({ id: r.accountId }).from(r).where(eq(r.enabled, true)).all()) {
    try {
      refillAccount(id, now);
    } catch (error) {
      logAudit('library_refill_failed', `account=${id} ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
