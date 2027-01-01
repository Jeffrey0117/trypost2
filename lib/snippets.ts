import { and, asc, eq, sql } from 'drizzle-orm';
import { getOrm } from './db';
import { snippets as s, threadsAccounts as a } from './schema';

// 海巡: words kept ready to copy while reading Threads by hand. The API cannot comment under strangers' posts,
// so this page sits next to Threads and hands over the sentence; pasting and sending stay the person's own.

export interface Snippet { id: number; account_id: number; topic: string; text: string; copies: number; copied_at: number | null }
type Result<T> = { ok: T } | { error: string };

const MAX_TEXT = 500; // one Threads comment
const MAX_TOPIC = 30;
const MAX_BATCH = 200;

const mine = (ownerId: string, id: number) => and(eq(s.id, id), eq(s.ownerId, ownerId));
const fields = { id: s.id, account_id: s.accountId, topic: s.topic, text: s.text, copies: s.copies, copied_at: s.copiedAt };

export function listSnippets(ownerId: string): Snippet[] {
  return getOrm().select(fields).from(s).where(eq(s.ownerId, ownerId)).orderBy(asc(s.id)).all();
}

function clean(topic: unknown, text: unknown): Result<{ topic: string; text: string }> {
  const words = typeof text === 'string' ? text.replace(/\r\n/g, '\n').trim() : '';
  const name = typeof topic === 'string' ? topic.trim() : '';
  if (!words) return { error: '還沒寫內容' };
  if ([...words].length > MAX_TEXT) return { error: `最多 ${MAX_TEXT} 字，Threads 一則留言只放得下這麼多` };
  if ([...name].length > MAX_TOPIC) return { error: `分類最多 ${MAX_TOPIC} 字` };
  return { ok: { topic: name, text: words } };
}

function ownsThreads(ownerId: string, accountId: number): boolean {
  return Boolean(getOrm().select({ id: a.id }).from(a).where(and(eq(a.id, accountId), eq(a.ownerId, ownerId), eq(a.platform, 'threads'))).get());
}

export function addSnippet(ownerId: string, accountId: number, topic: unknown, text: unknown): Result<{ id: number }> {
  const c = clean(topic, text);
  if ('error' in c) return c;
  if (!ownsThreads(ownerId, accountId)) return { error: '找不到這個 Threads 帳號' };
  const made = getOrm().insert(s).values({ ownerId, accountId, ...c.ok, createdAt: Date.now() }).onConflictDoNothing().returning({ id: s.id }).get();
  return made ? { ok: made } : { error: '這句已經有了' };
}

/** Many at once, from the owner's own tool. One bad line refuses them all; words already there are skipped. */
export function addSnippets(ownerId: string, accountId: number, items: unknown): Result<{ added: number; skipped: number }> {
  if (!Array.isArray(items) || !items.length || items.length > MAX_BATCH) return { error: `items 要有 1 到 ${MAX_BATCH} 句` };
  if (!ownsThreads(ownerId, accountId)) return { error: '找不到這個 Threads 帳號' };
  const rows: { topic: string; text: string }[] = [];
  for (const [i, item] of items.entries()) {
    const c = clean(item?.topic, item?.text);
    if ('error' in c) return { error: `第 ${i + 1} 句：${c.error}` };
    rows.push(c.ok);
  }
  const added = getOrm().transaction(tx => rows.reduce((n, row) =>
    n + Number(tx.insert(s).values({ ownerId, accountId, ...row, createdAt: Date.now() }).onConflictDoNothing().run().changes), 0));
  return { ok: { added, skipped: rows.length - added } };
}

export function updateSnippet(ownerId: string, id: number, topic: unknown, text: unknown): Result<true> {
  const c = clean(topic, text);
  if ('error' in c) return c;
  const orm = getOrm();
  const row = orm.select({ accountId: s.accountId }).from(s).where(mine(ownerId, id)).get();
  if (!row) return { error: '找不到這句' };
  const twin = orm.select({ id: s.id }).from(s).where(and(eq(s.accountId, row.accountId), eq(s.text, c.ok.text))).get();
  if (twin && twin.id !== id) return { error: '這句已經有了' };
  orm.update(s).set(c.ok).where(mine(ownerId, id)).run();
  return { ok: true };
}

export function markCopied(ownerId: string, id: number, now = Date.now()): boolean {
  return Number(getOrm().update(s).set({ copies: sql`${s.copies} + 1`, copiedAt: now }).where(mine(ownerId, id)).run().changes) > 0;
}

export function removeSnippet(ownerId: string, id: number): boolean {
  return Number(getOrm().delete(s).where(mine(ownerId, id)).run().changes) > 0;
}
