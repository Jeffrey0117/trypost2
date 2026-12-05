import { getDb } from './db';
import { parseSlots } from './slot-times';

export { DEFAULT_SLOTS, parseSlots } from './slot-times';

// "A few posts a day, new ones go to the back of the line": given the account's daily times (Taipei),
// a new post takes the first time slot after both "now (+lead)" and the account's last scheduled post.
// Taipei has no daylight saving, so a fixed +08:00 offset is exact.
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

/** `slots` given (e.g. by the API) wins; otherwise the account's own 一天幾篇/幾點; otherwise the defaults. */
export function nextSlotForAccount(accountId: number, slots?: unknown, now = Date.now()): number {
  if (slots === undefined || slots === null || slots === '') {
    const own = getDb().prepare('SELECT post_slots FROM threads_accounts WHERE id = ?').get(accountId) as { post_slots: string } | undefined;
    slots = own?.post_slots ?? '';
  }
  const row = getDb().prepare("SELECT MAX(scheduled_at) AS last FROM scheduled_posts WHERE account_id = ? AND status IN ('scheduled', 'publishing')")
    .get(accountId) as { last: number | null } | undefined;
  return pickNextSlot(now, row?.last ?? null, parseSlots(slots));
}

function accountSlots(accountId: number): number[] {
  const own = getDb().prepare('SELECT post_slots FROM threads_accounts WHERE id = ?').get(accountId) as { post_slots: string } | undefined;
  return parseSlots(own?.post_slots ?? '');
}

/** Where a new 排隊中 post goes: the slot after the account's last queued post (fixed-time posts don't push it back). */
export function nextQueueSlot(accountId: number, now = Date.now()): number {
  const row = getDb().prepare("SELECT MAX(scheduled_at) AS last FROM scheduled_posts WHERE account_id = ? AND queued = 1 AND status IN ('scheduled', 'publishing')")
    .get(accountId) as { last: number | null } | undefined;
  return pickNextSlot(now, row?.last ?? null, accountSlots(accountId));
}

/** Lays the account's 排隊中 posts out again on its current 發文時段, keeping their order (after a 時段 change or a removal). */
export function reflowQueue(accountId: number, now = Date.now()): number {
  const db = getDb();
  const slots = accountSlots(accountId);
  const rows = db.prepare("SELECT id FROM scheduled_posts WHERE account_id = ? AND queued = 1 AND status = 'scheduled' ORDER BY scheduled_at, id").all(accountId) as { id: number }[];
  const busy = db.prepare("SELECT MAX(scheduled_at) AS t FROM scheduled_posts WHERE account_id = ? AND queued = 1 AND status = 'publishing'").get(accountId) as { t: number | null };
  const update = db.prepare("UPDATE scheduled_posts SET scheduled_at = ? WHERE id = ? AND status = 'scheduled'");
  let after = Math.max(now + LEAD_MS, busy.t ?? 0);
  for (const row of rows) {
    const at = nextSlotAfter(after, slots);
    update.run(at, row.id);
    after = at;
  }
  return rows.length;
}
