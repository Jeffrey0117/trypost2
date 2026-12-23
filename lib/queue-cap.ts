// Laying posts out with a daily cap (內容庫自動補貨 on): pure, no db.
import { nextSlotAfter, skipQuiet } from './slot-times';

const TAIPEI_OFFSET_MS = 8 * 3600_000;
const DAY_MS = 86400_000;
/** A fixed-time post this close to a daily slot counts as being in it. */
const SAME_SLOT_MS = 10 * 60_000;

export const dayStart = (at: number) => Math.floor((at + TAIPEI_OFFSET_MS) / DAY_MS) * DAY_MS - TAIPEI_OFFSET_MS;

export interface Rule { slots: number[]; gap: number; quietStart: number; quietEnd: number }
/** taken: times of posts that will not move (fixed-time and already sent ones). They fill the day and keep their distance. */
export interface Layout { rule: Rule; cap: number; taken: number[] }

/** The first time for a post that comes after `prev`, not before `earliest`, on a day that still has room. */
function place(layout: Layout, prev: number | null, earliest: number, perDay: Map<number, number>): number {
  const { rule, cap, taken } = layout;
  const byGap = rule.gap > 0;
  const gapMs = rule.gap * 60_000;
  const onward = (from: number) => byGap ? skipQuiet(from, rule.quietStart, rule.quietEnd) : nextSlotAfter(from - 1, rule.slots);
  let at = byGap ? onward(Math.max(prev === null ? 0 : prev + gapMs, earliest)) : onward(Math.max(prev === null ? 0 : prev + 1, earliest));
  // every turn moves `at` later, past one taken time or one full day
  for (;;) {
    const near = taken.find(t => Math.abs(t - at) < (byGap ? gapMs : SAME_SLOT_MS));
    if (near !== undefined) { at = onward(byGap ? near + gapMs : at + 1); continue; }
    const day = dayStart(at);
    if ((perDay.get(day) ?? 0) >= cap) { at = onward(day + DAY_MS); continue; }
    return at;
  }
}

/** `count` times in order. `prev`: the post they go behind; `queuedBefore`: queued posts that stay where they are. */
export function layoutCapped(layout: Layout, count: number, earliest: number, prev: number | null = null, queuedBefore: number[] = []): number[] {
  const perDay = new Map<number, number>();
  const add = (at: number) => { const d = dayStart(at); perDay.set(d, (perDay.get(d) ?? 0) + 1); };
  layout.taken.forEach(add);
  queuedBefore.forEach(add);
  const times: number[] = [];
  for (let i = 0; i < count; i++) {
    const at = place(layout, times[i - 1] ?? prev, earliest, perDay);
    add(at);
    times.push(at);
  }
  return times;
}
