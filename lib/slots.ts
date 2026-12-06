import { getDb } from './db';
import { layoutByGap, parseSlots, skipQuiet } from './slot-times';

export { DEFAULT_SLOTS, parseSlots } from './slot-times';

// Where 「加入排程」 posts go. Each account has one of two rules:
//  - 發文時段 (queue_gap = 0): a few fixed times a day; a new post takes the first one after the last queued post.
//  - 每隔 N 分鐘 (queue_gap = N): a new post goes N minutes after the account's last scheduled post, skipping the
//    quiet hours. Taipei has no daylight saving, so a fixed +08:00 offset is exact.
const TAIPEI_OFFSET_MS = 8 * 3600_000;
const DAY_MS = 86400_000;
const LEAD_MS = 5 * 60_000;

/** The first slot strictly after `after` (epoch ms). Pure, for tests. */
export function nextSlotAfter(after: number, slotMinutes: number[]): number {
  const localMidnight = Math.floor((after + TAIPEI_OFFSET_MS) / DAY_MS) * DAY_MS - TAIPEI_OFFSET_MS;
  for (let day = 0; day < 400; day++) {
    for (const m of slotMinutes) {
      const at = localMidnight + day * DAY_MS + m * 60_000;
      if (at > after) return at;
    }
  }
  throw new Error('no slot found');
}

/** Pure core: next slot after max(now + lead, latest already-scheduled post of the account). */
export function pickNextSlot(now: number, latestScheduled: number | null, slotMinutes: number[]): number {
  const floor = Math.max(now + LEAD_MS, latestScheduled ?? 0);
  return nextSlotAfter(floor, slotMinutes);
}

interface Rule { slots: number[]; gap: number; quietStart: number; quietEnd: number }

function accountRule(accountId: number): Rule {
  const row = getDb().prepare('SELECT post_slots, queue_gap, quiet_start, quiet_end FROM threads_accounts WHERE id = ?').get(accountId) as
    { post_slots: string; queue_gap: number; quiet_start: number; quiet_end: number } | undefined;
  return { slots: parseSlots(row?.post_slots ?? ''), gap: row?.queue_gap ?? 0, quietStart: row?.quiet_start ?? 60, quietEnd: row?.quiet_end ?? 480 };
}

/** 每隔 N: N after the last scheduled post (any kind), or after the last one that went out; never sooner than now + lead. */
function nextByGapForAccount(accountId: number, rule: Rule, now: number): number {
  const db = getDb();
  const pending = db.prepare("SELECT MAX(scheduled_at) AS t FROM scheduled_posts WHERE account_id = ? AND status IN ('scheduled', 'publishing')").get(accountId) as { t: number | null };
  const sent = pending.t === null
    ? (db.prepare("SELECT MAX(posted_at) AS t FROM scheduled_posts WHERE account_id = ? AND status = 'posted'").get(accountId) as { t: number | null }).t
    : null;
  const last = pending.t ?? sent;
  const at = last === null ? now + LEAD_MS : Math.max(last + rule.gap * 60_000, now + LEAD_MS);
  return skipQuiet(at, rule.quietStart, rule.quietEnd);
}

/** `slots` given (e.g. by the API) wins; otherwise the account's own rule. */
export function nextSlotForAccount(accountId: number, slots?: unknown, now = Date.now()): number {
  if (slots === undefined || slots === null || slots === '') return nextQueueSlot(accountId, now);
  const row = getDb().prepare("SELECT MAX(scheduled_at) AS last FROM scheduled_posts WHERE account_id = ? AND status IN ('scheduled', 'publishing')")
    .get(accountId) as { last: number | null } | undefined;
  return pickNextSlot(now, row?.last ?? null, parseSlots(slots));
}

/** Where a new 排隊中 post goes under the account's rule. */
export function nextQueueSlot(accountId: number, now = Date.now()): number {
  const rule = accountRule(accountId);
  if (rule.gap > 0) return nextByGapForAccount(accountId, rule, now);
  const row = getDb().prepare("SELECT MAX(scheduled_at) AS last FROM scheduled_posts WHERE account_id = ? AND queued = 1 AND status IN ('scheduled', 'publishing')")
    .get(accountId) as { last: number | null } | undefined;
  return pickNextSlot(now, row?.last ?? null, rule.slots);
}

/** Lays the account's 排隊中 posts out again in their order (after a rule change or a removal).
 *  startAt: where the first one may go (每隔 N: the freed slot of a removed post, so the rest close the gap). */
export function reflowQueue(accountId: number, now = Date.now(), startAt?: number, byWritten = false): number {
  const db = getDb();
  const rule = accountRule(accountId);
  // byWritten (重排): the line is the order the posts were written in, whatever times they had before.
  const order = byWritten ? 'created_at, id' : 'scheduled_at, id';
  const rows = db.prepare(`SELECT id, scheduled_at FROM scheduled_posts WHERE account_id = ? AND queued = 1 AND status = 'scheduled' ORDER BY ${order}`).all(accountId) as { id: number; scheduled_at: number }[];
  if (rows.length === 0) return 0;
  const busy = db.prepare("SELECT MAX(scheduled_at) AS t FROM scheduled_posts WHERE account_id = ? AND queued = 1 AND status = 'publishing'").get(accountId) as { t: number | null };
  const update = db.prepare("UPDATE scheduled_posts SET scheduled_at = ? WHERE id = ? AND status = 'scheduled'");
  if (rule.gap > 0) {
    const earliest = Math.min(...rows.map(r => r.scheduled_at));
    const first = Math.min(startAt ?? earliest, earliest);
    const floor = Math.max(now + LEAD_MS, busy.t === null ? 0 : busy.t + rule.gap * 60_000);
    const times = layoutByGap(Math.max(first, floor), rows.length, rule.gap, rule.quietStart, rule.quietEnd);
    rows.forEach((row, i) => update.run(times[i], row.id));
    return rows.length;
  }
  let after = Math.max(now + LEAD_MS, busy.t ?? 0);
  for (const row of rows) {
    const at = nextSlotAfter(after, rule.slots);
    update.run(at, row.id);
    after = at;
  }
  return rows.length;
}
