import { getDb } from './db';

// "A few posts a day, new ones go to the back of the line": given the account's daily times (Taipei),
// a new post takes the first time slot after both "now (+lead)" and the account's last scheduled post.
// Taipei has no daylight saving, so a fixed +08:00 offset is exact.
const TAIPEI_OFFSET_MS = 8 * 3600_000;
const DAY_MS = 86400_000;
export const DEFAULT_SLOTS = ['12:00', '20:00'];
const LEAD_MS = 5 * 60_000;

/** "12:00,20:00" or ["9:30"] → sorted unique minutes-of-day; bad entries dropped, empty → defaults. */
export function parseSlots(input: unknown): number[] {
  const raw = Array.isArray(input) ? input : String(input ?? '').split(',');
  const mins = raw.map(s => /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(s)))
    .filter((m): m is RegExpExecArray => !!m && Number(m[1]) < 24 && Number(m[2]) < 60)
    .map(m => Number(m[1]) * 60 + Number(m[2]));
  const unique = [...new Set(mins)].sort((a, b) => a - b).slice(0, 24);
  return unique.length ? unique : parseSlots(DEFAULT_SLOTS);
}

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

export function nextSlotForAccount(accountId: number, slots: unknown, now = Date.now()): number {
  const row = getDb().prepare("SELECT MAX(scheduled_at) AS last FROM scheduled_posts WHERE account_id = ? AND status IN ('scheduled', 'publishing')")
    .get(accountId) as { last: number | null } | undefined;
  return pickNextSlot(now, row?.last ?? null, parseSlots(slots));
}
