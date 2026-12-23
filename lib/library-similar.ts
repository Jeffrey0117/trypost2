import { and, eq, ne, sql } from 'drizzle-orm';
import { getOrm } from './db';
import { libraryItems as i, scheduledPosts as p, threadsAccounts as a } from './schema';
import { percent, SimilarIndex } from './similar';
import { textKey } from './library';

// 相似內容 across one owner's 內容庫 and posts. Built once per change (a fingerprint of the texts), not per page.

export interface Similar { label: string; score: number; itemId: number | null }

interface Doc { key: string; label: string; itemId: number | null; text: string }
interface Built { fingerprint: string; docs: Map<string, Doc>; index: SimilarIndex<string>; byItem: Map<number, Similar> }
const cache = new Map<string, Built>();

function fingerprint(ownerId: string): string {
  const orm = getOrm();
  const items = orm.select({ n: sql<number>`count(*)`, at: sql<number>`max(${i.updatedAt})`, len: sql<number>`sum(length(${i.text}))` }).from(i).where(eq(i.ownerId, ownerId)).get();
  const posts = orm.select({ n: sql<number>`count(*)`, top: sql<number>`max(${p.id})`, len: sql<number>`sum(length(${p.text}))` }).from(p).innerJoin(a, eq(a.id, p.accountId))
    .where(and(eq(a.ownerId, ownerId), ne(p.status, 'cancelled'))).get();
  // numbers can come back as BigInt from SQLite
  return JSON.stringify([items, posts], (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
}

function docsOf(ownerId: string): Doc[] {
  const orm = getOrm();
  const items = orm.select({ id: i.id, code: i.code, text: sql<string>`COALESCE(${p.text}, ${i.text})`, postId: i.postId }).from(i).leftJoin(p, eq(p.id, i.postId)).where(eq(i.ownerId, ownerId)).all();
  const linked = new Set(items.map(r => r.postId).filter(Boolean));
  const posts = orm.select({ id: p.id, text: p.text, username: a.username }).from(p).innerJoin(a, eq(a.id, p.accountId))
    .where(and(eq(a.ownerId, ownerId), ne(p.status, 'cancelled'))).all().filter(r => !linked.has(r.id));
  return [
    ...items.map(r => ({ key: `i${r.id}`, label: `內容庫 ${r.code || `#${r.id}`}`, itemId: r.id, text: r.text })),
    ...posts.map(r => ({ key: `p${r.id}`, label: `@${r.username} 的貼文`, itemId: null, text: r.text })),
  ];
}

function built(ownerId: string): Built {
  const print = fingerprint(ownerId);
  const have = cache.get(ownerId);
  if (have?.fingerprint === print) return have;
  const docs = new Map(docsOf(ownerId).map(d => [d.key, d]));
  const index = new SimilarIndex<string>();
  for (const d of docs.values()) index.add(d.key, d.text);
  const byItem = new Map<number, Similar>();
  for (const d of docs.values()) {
    if (d.itemId === null) continue;
    const hit = index.match(d.text, d.key);
    // the very same words are 重複, a different check
    if (hit && textKey(docs.get(hit.id)!.text) !== textKey(d.text)) {
      const other = docs.get(hit.id)!;
      byItem.set(d.itemId, { label: other.label, score: hit.score, itemId: other.itemId });
    }
  }
  const next = { fingerprint: print, docs, index, byItem };
  cache.set(ownerId, next);
  return next;
}

/** Library post id → the most similar other post. */
export function similarItems(ownerId: string): Map<number, Similar> {
  return built(ownerId).byItem;
}

/** For new texts (an import, AI drafts): the most similar post already there, or an earlier text of the same batch.
 *  Identical words are left out (that is 重複). '' = nothing close. */
export function similarToNew(ownerId: string, texts: string[], batchLabel = (n: number) => `這批的第 ${n + 1} 篇`): string[] {
  const { docs, index } = built(ownerId);
  const batch = new SimilarIndex<number>();
  return texts.map((text, n) => {
    const key = textKey(text);
    const old = index.match(text);
    const mine = batch.match(text);
    batch.add(n, text);
    const oldOk = old && textKey(docs.get(old.id)!.text) !== key ? old : null;
    const mineOk = mine && textKey(texts[mine.id]) !== key ? mine : null;
    if (oldOk && (!mineOk || oldOk.score >= mineOk.score)) return `跟${docs.get(oldOk.id)!.label}很像（${percent(oldOk.score)}）`;
    if (mineOk) return `跟${batchLabel(mineOk.id)}很像（${percent(mineOk.score)}）`;
    return '';
  });
}
