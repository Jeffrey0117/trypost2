import { and, desc, eq } from 'drizzle-orm';
import { getOrm, logAudit } from './db';
import { savedPosts as s } from './schema';

// 收藏: someone else's Threads post, kept to learn from, note, answer by hand later, or turn into an own post.
// The official API cannot reply under strangers' posts, so answering stays a tap in the Threads app.

export interface SavedPost { id: number; url: string; author: string; text: string; note: string; reply_draft: string; created_at: number }
type Result<T> = { ok: T } | { error: string };

const MAX_NOTE = 2000;
const FETCH_TIMEOUT_MS = 8000;
const POST_URL = /https?:\/\/(?:www\.)?threads\.(?:net|com)\/@([\w.]+)\/post\/([\w-]+)/;

/** The post link inside whatever was pasted or shared (share text often has words around it), in one fixed form. */
export function parsePostUrl(input: string): { url: string; handle: string } | null {
  const m = POST_URL.exec(input);
  return m ? { url: `https://www.threads.com/@${m[1]}/post/${m[2]}`, handle: m[1] } : null;
}

const decode = (v: string) => v
  .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function metaContent(html: string, prop: string): string {
  const tag = html.match(new RegExp(`<meta[^>]+(?:property|name)="${prop}"[^>]*>`))?.[0] || '';
  return decode(tag.match(/content="([^"]*)"/)?.[1] || '');
}

/** Author ("Name (@handle) on Threads" → "Name") and text from the public page's preview tags. */
export function readPreview(html: string): { author: string; text: string } {
  const title = metaContent(html, 'og:title');
  return { author: title.replace(/\s*\(@[\w.]+\)\s*on Threads\s*$/, '').trim(), text: metaContent(html, 'og:description').trim() };
}

async function fetchPreview(url: string): Promise<{ author: string; text: string }> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    return res.ok ? readPreview(await res.text()) : { author: '', text: '' };
  } catch {
    return { author: '', text: '' };
  }
}

const fields = { id: s.id, url: s.url, author: s.author, text: s.text, note: s.note, reply_draft: s.replyDraft, created_at: s.createdAt };

export function listSaved(ownerId: string): SavedPost[] {
  return getOrm().select(fields).from(s).where(eq(s.ownerId, ownerId)).orderBy(desc(s.createdAt), desc(s.id)).all();
}

/** Keep a post. Saving the same one again just brings it back to the top. Text that can't be read: the link is kept anyway. */
export async function savePost(ownerId: string, input: string, read = fetchPreview, now = Date.now()): Promise<Result<SavedPost>> {
  const parsed = parsePostUrl(input);
  if (!parsed) return { error: '這不是 Threads 貼文的連結' };
  const orm = getOrm();
  const mine = and(eq(s.ownerId, ownerId), eq(s.url, parsed.url));
  if (orm.select({ id: s.id }).from(s).where(mine).get()) {
    orm.update(s).set({ createdAt: now }).where(mine).run();
  } else {
    const preview = await read(parsed.url);
    orm.insert(s).values({ ownerId, url: parsed.url, author: preview.author || parsed.handle, text: preview.text, createdAt: now })
      .onConflictDoUpdate({ target: [s.ownerId, s.url], set: { createdAt: now } }).run();
    logAudit('saved_post_added', parsed.url);
  }
  return { ok: orm.select(fields).from(s).where(mine).get()! };
}

export function updateSaved(ownerId: string, id: number, patch: { note?: unknown; reply?: unknown }): Result<true> {
  const set: { note?: string; replyDraft?: string } = {};
  if (typeof patch.note === 'string') set.note = patch.note.slice(0, MAX_NOTE);
  if (typeof patch.reply === 'string') set.replyDraft = patch.reply.slice(0, MAX_NOTE);
  if (!Object.keys(set).length) return { error: '沒有要改的' };
  const done = getOrm().update(s).set(set).where(and(eq(s.id, id), eq(s.ownerId, ownerId))).run();
  return Number(done.changes) > 0 ? { ok: true } : { error: '找不到這篇收藏' };
}

export function removeSaved(ownerId: string, id: number): boolean {
  return Number(getOrm().delete(s).where(and(eq(s.id, id), eq(s.ownerId, ownerId))).run().changes) > 0;
}
