// 內容庫: which post goes next. Pure, no db.
import type { ContentType } from './schema';

const DAY_MS = 86400_000;
const TAIPEI_OFFSET_MS = 8 * 3600_000;
/** 時效文 with no expiry of its own: good for this long after it was checked. */
export const VERIFIED_DAYS = 30;

export interface Candidate { id: number; topic: string; strategies: string[]; series: string; seriesNumber: number | null; contentType: ContentType; verifiedAt: string; expiresAt: string; hasImage: boolean }
export type Recent = Pick<Candidate, 'topic' | 'strategies' | 'series' | 'hasImage'>;

const dayOf = (at: number) => new Date(at + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);

/** Why a post may not go out at `at`; '' = it may. */
export function notNow(c: Pick<Candidate, 'contentType' | 'verifiedAt' | 'expiresAt'>, at: number): string {
  if (c.expiresAt && dayOf(at) > c.expiresAt) return '已過期';
  if (c.contentType !== 'timely') return '';
  if (!c.verifiedAt) return '時效文還沒查證';
  if (!c.expiresAt && at > Date.parse(`${c.verifiedAt}T00:00:00+08:00`) + (VERIFIED_DAYS + 1) * DAY_MS) return `查證超過 ${VERIFIED_DAYS} 天`;
  return '';
}

/** Lowest number still waiting per series (posts on hold count too: a series goes out in order). */
export function seriesHeads(waiting: Pick<Candidate, 'series' | 'seriesNumber'>[]): Map<string, number> {
  const heads = new Map<string, number>();
  for (const w of waiting) {
    if (w.series && w.seriesNumber !== null) heads.set(w.series, Math.min(heads.get(w.series) ?? Infinity, w.seriesNumber));
  }
  return heads;
}

function clash(c: Candidate, recent: Recent[]): number {
  const [last, ...older] = recent;
  if (!last) return 0;
  let score = 0;
  if (c.topic && c.topic === last.topic) score += 100;
  if (c.series && c.series === last.series) score += 50;
  score += 20 * c.strategies.filter(s => last.strategies.includes(s)).length;
  score += 10 * older.slice(0, 2).filter(r => c.topic && r.topic === c.topic).length;
  if (c.hasImage && last.hasImage) score += 5;
  return score;
}

/** recent: the posts right before this one, newest first. Ties: the topic with most posts left, then import order. */
export function pickNext<T extends Candidate>(ready: T[], recent: Recent[], at: number, heads: Map<string, number>): T | null {
  const left = new Map<string, number>();
  for (const c of ready) left.set(c.topic, (left.get(c.topic) ?? 0) + 1);
  let best: T | null = null;
  let bestScore = Infinity;
  for (const c of ready) {
    if (notNow(c, at)) continue;
    if (c.series && c.seriesNumber !== null && c.seriesNumber > (heads.get(c.series) ?? Infinity)) continue;
    const score = clash(c, recent);
    const better = !best || score < bestScore || (score === bestScore
      && ((left.get(c.topic) ?? 0) - (left.get(best.topic) ?? 0) || best.id - c.id) > 0);
    if (better) { best = c; bestScore = score; }
  }
  return best;
}
