import { normalizeText } from './library-parse';

// 相似內容: posts that say the same thing in other words. textKey only catches the same words; this compares
// two-character pieces (works for Chinese without a dictionary). MinHash + bands find candidates fast, then the
// real overlap decides. 2,700 posts take well under a second.

/** Share of two-character pieces two posts have in common (Jaccard) from which they count as 相似. */
export const SIMILAR_AT = 0.45;
const HASHES = 64;
const BAND = 4; // 16 bands of 4: pairs around 0.45 and up almost always meet in some band
const MIN_PIECES = 12; // shorter than this, everything looks like everything

export interface Match<Id> { id: Id; score: number }

function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let n = 0; n < s.length; n++) { h ^= s.charCodeAt(n); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** Fixed (seeded) mixers, so a signature means the same in every run. */
const SEEDS = Array.from({ length: HASHES }, (_, n) => [hash32(`a${n}`) | 1, hash32(`b${n}`)] as const);

export function pieces(text: string): Set<string> {
  const t = normalizeText(text);
  const out = new Set<string>();
  for (let n = 0; n + 1 < t.length; n++) out.add(t.slice(n, n + 2));
  return out;
}

function signature(set: Set<string>): Uint32Array {
  const sig = new Uint32Array(HASHES).fill(0xffffffff);
  for (const piece of set) {
    const h = hash32(piece);
    for (let k = 0; k < HASHES; k++) {
      const v = (Math.imul(h, SEEDS[k][0]) + SEEDS[k][1]) >>> 0;
      if (v < sig[k]) sig[k] = v;
    }
  }
  return sig;
}

export function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  let both = 0;
  for (const p of small) if (big.has(p)) both++;
  return both / (a.size + b.size - both);
}

/** Posts added one by one; match() finds the most similar one already in. */
export class SimilarIndex<Id> {
  private sets = new Map<Id, Set<string>>();
  private bands = new Map<string, Id[]>();

  add(id: Id, text: string): void {
    const set = pieces(text);
    if (set.size < MIN_PIECES || this.sets.has(id)) return;
    this.sets.set(id, set);
    for (const key of bandKeys(set)) {
      const list = this.bands.get(key);
      if (list) list.push(id); else this.bands.set(key, [id]);
    }
  }

  /** Most similar post at or above `at` (never `self`); null when none. */
  match(text: string, self?: Id, at = SIMILAR_AT): Match<Id> | null {
    const set = pieces(text);
    if (set.size < MIN_PIECES) return null;
    const seen = new Set<Id>();
    let best: Match<Id> | null = null;
    for (const key of bandKeys(set)) {
      for (const id of this.bands.get(key) ?? []) {
        if (id === self || seen.has(id)) continue;
        seen.add(id);
        const score = overlap(set, this.sets.get(id)!);
        if (score >= at && (!best || score > best.score)) best = { id, score };
      }
    }
    return best;
  }

  get size(): number { return this.sets.size; }
}

function bandKeys(set: Set<string>): string[] {
  const sig = signature(set);
  const keys: string[] = [];
  for (let b = 0; b < HASHES; b += BAND) keys.push(`${b}:${Array.from(sig.subarray(b, b + BAND)).join('.')}`);
  return keys;
}

export const percent = (score: number) => `${Math.round(score * 100)}%`;
