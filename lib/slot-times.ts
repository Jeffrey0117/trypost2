// An account's daily posting times ("一天幾篇、幾點"), as minutes after midnight Taipei.
// Pure (no db), so the dashboard can use it too.
export const DEFAULT_SLOTS = ['12:00', '20:00'];
export const MAX_SLOTS = 12;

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
