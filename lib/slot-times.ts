// An account's daily posting times ("一天幾篇、幾點"), as minutes after midnight Taipei.
// Pure (no db), so the dashboard can use it too.
export const DEFAULT_SLOTS = ['12:00', '20:00'];
export const MAX_SLOTS = 15;

/** "12:00,20:00" or ["9:30"] → sorted unique minutes-of-day; bad entries dropped, empty → defaults. */
export function parseSlots(input: unknown): number[] {
  const raw = Array.isArray(input) ? input : String(input ?? '').split(',');
  const mins = raw.map(s => /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(s)))
    .filter((m): m is RegExpExecArray => !!m && Number(m[1]) < 24 && Number(m[2]) < 60)
    .map(m => Number(m[1]) * 60 + Number(m[2]));
  const unique = [...new Set(mins)].sort((a, b) => a - b).slice(0, MAX_SLOTS);
  return unique.length ? unique : parseSlots(DEFAULT_SLOTS);
}

export const formatMinutes = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** A starting point when you pick "N posts a day": spread between 09:00 and 22:00, on the half hour. */
export function spreadSlots(n: number): string[] {
  const count = Math.max(1, Math.min(MAX_SLOTS, Math.round(n)));
  if (count === 1) return ['12:00'];
  if (count === 2) return [...DEFAULT_SLOTS];
  const start = 9 * 60, end = 22 * 60;
  const step = (end - start) / (count - 1);
  return Array.from({ length: count }, (_, i) => formatMinutes(Math.round((start + i * step) / 30) * 30));
}

// ---- 每隔 N mode: posts N minutes apart, never inside the quiet hours ----
const TAIPEI_OFFSET_MS = 8 * 3600_000;
const DAY_MS = 86400_000;
export const DEFAULT_QUIET = { start: 60, end: 480 }; // 01:00–08:00
export const MIN_GAP = 10;
export const MAX_GAP = 24 * 60;

/** Minutes after midnight (Taipei) of an instant. */
export const minuteOfDay = (at: number) => Math.floor((((at + TAIPEI_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS / 60_000);

/** Inside [start, end) — the window may wrap midnight (23:00–07:00). start == end = no quiet hours. */
export function isQuiet(at: number, start: number, end: number): boolean {
  if (start === end) return false;
  const m = minuteOfDay(at);
  return start < end ? m >= start && m < end : m >= start || m < end;
}

/** If `at` falls in the quiet hours, push it to when they end; otherwise leave it. */
export function skipQuiet(at: number, start: number, end: number): number {
  if (!isQuiet(at, start, end)) return at;
  const m = minuteOfDay(at);
  const wait = ((end - m) + 1440) % 1440;
  return at - (at % 60_000) + wait * 60_000;
}

/** The time N minutes after `prev`, out of the quiet hours. */
export const nextByGap = (prev: number, gapMinutes: number, quietStart: number, quietEnd: number) => skipQuiet(prev + gapMinutes * 60_000, quietStart, quietEnd);

/** 每隔 N 重排: `count` times starting at `first` (pushed out of the quiet hours), each N after the one before. */
export function layoutByGap(first: number, count: number, gapMinutes: number, quietStart: number, quietEnd: number): number[] {
  const times: number[] = [];
  let at = skipQuiet(first, quietStart, quietEnd);
  for (let i = 0; i < count; i++) {
    if (i > 0) at = nextByGap(at, gapMinutes, quietStart, quietEnd);
    times.push(at);
  }
  return times;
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
