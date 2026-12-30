import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { getOrm, logAudit } from './db';
import { libraryItems as i, postMetrics as m, scheduledPosts as p, threadsAccounts as a, type LibraryStatus, type PostStatus } from './schema';
import type { Platform } from './accounts';
import { badDay, cleanDay, normalizeText, type LibraryDraft } from './library-parse';
import { notNow } from './library-pick';
import { rememberTerms, termName } from './library-terms';
import { cancelScheduledPost, validatePostInput } from './manual-posts';
import { isVideoName } from './video';
import { validateOwnedMedia } from './media';
import { similarItems, type Similar } from './library-similar';
import { parseChecks } from './library-checks';
import { linksIn, linksToReply, validateReplies } from './post-replies';

// 內容庫: posts written ahead and tagged. lib/library-refill.ts moves them into the queue; from then on the
// post itself lives in scheduled_posts and the item keeps its tags (and leads to its numbers).

export const MAX_ITEMS_PER_IMPORT = 3000;
export const PAGE_SIZE = 50;
type Result<T> = { ok: T } | { error: string };

/** ready 可發 · hold 暫停 · queued 佇列中 · posted 已發 · failed 失敗 · pulled 已撤下 (taken out of the queue by hand) */
export type ItemState = 'ready' | 'hold' | 'queued' | 'posted' | 'failed' | 'pulled';
export const ITEM_STATES: ItemState[] = ['ready', 'hold', 'queued', 'posted', 'failed', 'pulled'];

export const textKey = (text: string) => crypto.createHash('sha256').update(normalizeText(text) || text.trim()).digest('hex').slice(0, 32);
/** The key of a post with its replies: the same words with another link are another post, wherever the link sits. */
export const postKey = (text: string, replies: string[]) => textKey([text, ...linksIn(replies)].join('\n'));

const stateSql = sql<ItemState>`CASE
  WHEN ${i.postId} IS NULL THEN ${i.status}
  WHEN ${p.status} IN ('scheduled', 'publishing') THEN 'queued'
  WHEN ${p.status} = 'posted' THEN 'posted'
  WHEN ${p.status} IN ('failed', 'unknown') THEN 'failed'
  ELSE 'pulled' END`;

const fields = {
  id: i.id, account_id: i.accountId, username: a.username, platform: a.platform, code: i.code,
  // once queued, the words that go out are the queue's (they can be edited there)
  text: sql<string>`COALESCE(${p.text}, ${i.text})`, media: i.media, post_media: p.media, replies: i.replies, post_replies: p.replies,
  topic: i.topic, strategies: i.strategies, series: i.series, series_number: i.seriesNumber, emotion: i.emotion, content_type: i.contentType,
  source: i.source, verified_at: i.verifiedAt, expires_at: i.expiresAt, problem: i.problem, state: stateSql,
  material_id: i.materialId, origin: i.origin, angle: i.angle, checks: i.checks,
  scheduled_at: p.scheduledAt, posted_at: p.postedAt, url: p.threadsUrl, error: p.error,
  views: m.views, likes: m.likes, comments: m.comments, shares: m.shares,
};

export interface LibraryFilter { q?: string; state?: string; topic?: string; strategy?: string; series?: string; accountId?: number; type?: string; image?: string; check?: string; similar?: string; origin?: string; materialId?: number }

function where(ownerId: string, f: LibraryFilter): SQL | undefined {
  const parts: (SQL | undefined)[] = [eq(i.ownerId, ownerId)];
  if (f.q) parts.push(sql`(instr(lower(COALESCE(${p.text}, ${i.text})), lower(${f.q})) > 0 OR instr(lower(${i.code}), lower(${f.q})) > 0 OR instr(lower(${i.source}), lower(${f.q})) > 0
    OR instr(lower(COALESCE(${p.replies}, ${i.replies})), lower(${f.q})) > 0)`);
  if (f.state) parts.push(sql`${stateSql} = ${f.state}`);
  if (f.topic) parts.push(eq(i.topic, f.topic === '-' ? '' : f.topic));
  if (f.series) parts.push(eq(i.series, f.series === '-' ? '' : f.series));
  if (f.strategy) parts.push(f.strategy === '-' ? sql`${i.strategies} = '[]'` : sql`instr(${i.strategies}, ${JSON.stringify(f.strategy)}) > 0`);
  if (f.accountId) parts.push(eq(i.accountId, f.accountId));
  if (f.type === 'timely' || f.type === 'evergreen') parts.push(eq(i.contentType, f.type));
  if (f.image) parts.push(f.image === 'yes' ? sql`${i.media} <> '[]'` : sql`${i.media} = '[]'`);
  if (f.check === 'todo') parts.push(and(eq(i.contentType, 'timely'), eq(i.verifiedAt, '')));
  if (f.origin === 'ai' || f.origin === 'import') parts.push(eq(i.origin, f.origin));
  if (f.materialId) parts.push(eq(i.materialId, f.materialId));
  if (f.similar) parts.push(inArray(i.id, [...similarItems(ownerId).keys()]));
  return and(...parts);
}

const joined = () => getOrm().select(fields).from(i).leftJoin(p, eq(p.id, i.postId)).leftJoin(a, eq(a.id, i.accountId)).leftJoin(m, eq(m.postId, i.postId));

export function listItems(ownerId: string, filter: LibraryFilter, page = 0) {
  const rows = joined().where(where(ownerId, filter)).orderBy(asc(i.id)).limit(PAGE_SIZE).offset(Math.max(0, page) * PAGE_SIZE).all()
    .map(({ post_media, post_replies, checks, ...r }) => ({ ...r, media: post_media ?? r.media, replies: post_replies ?? r.replies, checks: parseChecks(checks), stuck_behind: null as number | null, similar: null as Similar | null }));
  const similar = similarItems(ownerId);
  const stuck = stuckSeries(ownerId);
  for (const [n, r] of rows.entries()) {
    const head = r.state === 'ready' && r.series_number !== null ? stuck.get(`${r.account_id}|${r.series}`) : undefined;
    if (head !== undefined && r.series_number! > head) rows[n] = { ...rows[n], stuck_behind: head };
    const like = similar.get(r.id);
    if (like) rows[n] = { ...rows[n], similar: like };
  }
  return { rows, total: matchingIds(ownerId, filter).length, counts: stateCounts(ownerId, filter) };
}

/** Series whose next number is 暫停: the rest of that series waits for it. account|series → that number. */
function stuckSeries(ownerId: string): Map<string, number> {
  const heads = new Map<string, { n: number; status: LibraryStatus }>();
  for (const r of getOrm().select({ accountId: i.accountId, series: i.series, n: i.seriesNumber, status: i.status }).from(i)
    .where(and(eq(i.ownerId, ownerId), isNull(i.postId), ne(i.series, ''), isNotNull(i.seriesNumber))).all()) {
    const key = `${r.accountId}|${r.series}`;
    const head = heads.get(key);
    if (!head || r.n! < head.n || (r.n === head.n && r.status === 'ready')) heads.set(key, { n: r.n!, status: r.status });
  }
  return new Map([...heads].filter(([, h]) => h.status === 'hold').map(([key, h]) => [key, h.n]));
}

export type LibraryRow = ReturnType<typeof listItems>['rows'][number];

/** Every match, for 「選取全部」. */
export function matchingIds(ownerId: string, filter: LibraryFilter): number[] {
  return getOrm().select({ id: i.id }).from(i).leftJoin(p, eq(p.id, i.postId)).where(where(ownerId, filter)).orderBy(asc(i.id)).all().map(r => r.id);
}

function stateCounts(ownerId: string, filter: LibraryFilter): Record<ItemState, number> {
  const rows = getOrm().select({ state: stateSql, n: sql<number>`count(*)`.mapWith(Number) }).from(i).leftJoin(p, eq(p.id, i.postId))
    .where(where(ownerId, { ...filter, state: undefined })).groupBy(stateSql).all();
  const n = (s: ItemState) => rows.find(r => r.state === s)?.n ?? 0;
  return { ready: n('ready'), hold: n('hold'), queued: n('queued'), posted: n('posted'), failed: n('failed'), pulled: n('pulled') };
}

// ---------- import ----------

/** Drafts that already exist: in the library, or among this owner's posts. postKey → where. */
export function findDuplicates(ownerId: string, drafts: { text: string; replies?: string[] }[]): Map<string, string> {
  // with its links in the words or already in a reply (importItems moves them), it is the same post
  const wanted = new Map(drafts.flatMap(({ text, replies = [] }) => {
    const key = postKey(text, replies), moved = linksToReply(text, replies);
    return [[key, key], [postKey(moved.text, moved.replies), key]] as const;
  }));
  const found = new Map<string, string>();
  const orm = getOrm();
  for (const r of orm.select({ text: p.text, replies: p.replies, username: a.username }).from(p).innerJoin(a, eq(a.id, p.accountId)).where(and(eq(a.ownerId, ownerId), ne(p.status, 'cancelled'))).all()) {
    if (!r.text.trim()) continue;
    const key = wanted.get(postKey(r.text, r.replies)) ?? wanted.get(textKey(r.text));
    if (key) found.set(key, `@${r.username} 的貼文`);
  }
  for (const r of orm.select({ key: i.textKey, code: i.code }).from(i).where(eq(i.ownerId, ownerId)).all()) {
    const key = wanted.get(r.key);
    if (key) found.set(key, `內容庫${r.code ? ` ${r.code}` : ''}`);
  }
  return found;
}

export interface ImportItem extends Partial<Omit<LibraryDraft, 'images' | 'issues'>> { media?: unknown; missing?: unknown }

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Never cut short: too long for a post is a reason to wait, not to lose words. */
const MAX_STORED_TEXT = 50_000;
const fullText = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

const strategyList = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map(termName).filter(Boolean))].slice(0, 20);
const number = (v: unknown) => (Number.isInteger(v) && Number(v) >= 0 ? Number(v) : null);

/** Why this post cannot go out on this account; '' = fine. */
function whyNot(accountId: number, platform: Platform, text: string, mediaCount: number, replies: string[]): string {
  const check = validatePostInput({ accountId, text, scheduledAt: null, platform, mediaCount });
  if ('error' in check) return check.error;
  const chain = validateReplies(replies);
  if ('error' in chain) return chain.error;
  return chain.length && platform !== 'threads' ? '接的留言只有 Threads 能發，IG 要先拿掉' : '';
}

export function targetAccount(ownerId: string, accountId: unknown): Result<{ id: number; platform: Platform }> {
  const row = getOrm().select({ id: a.id, platform: a.platform }).from(a).where(and(eq(a.id, Number(accountId)), eq(a.ownerId, ownerId))).get();
  if (!row) return { error: '請選一個帳號' };
  return row.platform !== 'threads' && row.platform !== 'instagram' ? { error: '內容庫只能放 Threads 和 IG 的貼文' } : { ok: row };
}

/** All or nothing, except that a post this account already has is left out (so sending the same file twice is harmless). */
/** draft: everything goes in on hold. One with a problem is refused, because fixing a problem later would let it go by itself (updateItems). */
export function importItems(ownerId: string, accountId: unknown, list: unknown, { draft = false } = {}): Result<{ added: number; skipped: number; held: number }> {
  const target = targetAccount(ownerId, accountId);
  if ('error' in target) return target;
  if (!Array.isArray(list) || !list.length || list.length > MAX_ITEMS_PER_IMPORT) return { error: `一次 1 到 ${MAX_ITEMS_PER_IMPORT} 篇` };
  const { id, platform } = target.ok;
  const orm = getOrm();
  const have = new Set(orm.select({ key: i.textKey }).from(i).where(and(eq(i.ownerId, ownerId), eq(i.accountId, id))).all().map(r => r.key));
  for (const r of orm.select({ text: p.text, replies: p.replies }).from(p).where(and(eq(p.accountId, id), ne(p.status, 'cancelled'))).all()) {
    if (r.text.trim()) [textKey(r.text), postKey(r.text, r.replies)].forEach(k => have.add(k));
  }

  const now = Date.now();
  const rows: (typeof i.$inferInsert)[] = [];
  for (const [n, raw] of (list as ImportItem[]).entries()) {
    const media = validateOwnedMedia(ownerId, raw?.media);
    if (!media || media.some(isVideoName)) return { error: `第 ${n + 1} 篇的圖片不對，重新匯入看看` };
    const written = fullText(raw?.text);
    if (written.length > MAX_STORED_TEXT) return { error: `第 ${n + 1} 篇太長了` };
    if (!written) return { error: `第 ${n + 1} 篇沒有正文` };
    // too long or too many: kept, and whyNot puts the post on hold
    const given = (Array.isArray(raw.replies) ? raw.replies : []).map(fullText).filter(Boolean);
    if (given.join('').length > MAX_STORED_TEXT) return { error: `第 ${n + 1} 篇的留言太長了` };
    const { text, replies } = platform === 'threads' ? linksToReply(written, given) : { text: written, replies: given };
    const key = postKey(text, replies);
    // also as it was written: a file imported before links moved to the reply is still the same file
    if (have.has(key) || have.has(postKey(written, given))) continue;
    have.add(key);
    const missing = str(raw.missing, 300);
    const problem = missing ? `缺圖：${missing}` : whyNot(id, platform, text, media.length, replies)
      || badDay({ verifiedAt: str(raw.verifiedAt, 20), expiresAt: str(raw.expiresAt, 20) });
    if (draft && problem) return { error: `第 ${n + 1} 篇：${problem}` };
    rows.push({
      ownerId, accountId: id, code: str(raw.code, 40), text, textKey: key, media, replies, topic: termName(raw.topic), strategies: strategyList(raw.strategies),
      series: termName(raw.series), seriesNumber: number(raw.seriesNumber), emotion: str(raw.emotion, 60), contentType: raw.contentType === 'timely' ? 'timely' : 'evergreen',
      source: str(raw.source, 2000), verifiedAt: cleanDay(str(raw.verifiedAt, 20)), expiresAt: cleanDay(str(raw.expiresAt, 20)),
      status: problem || draft ? 'hold' : 'ready', problem, createdAt: now, updatedAt: now,
    });
  }
  orm.transaction(tx => { for (const row of rows) tx.insert(i).values(row).run(); });
  rememberTerms(ownerId, rows);
  logAudit('library_imported', `account=${id} added=${rows.length}`);
  return { ok: { added: rows.length, skipped: list.length - rows.length, held: rows.filter(r => r.status === 'hold').length } };
}

export interface WrittenDraft {
  text: string; replies: string[]; topic: string; strategies: string[]; series: string; seriesNumber: number | null; emotion: string;
  contentType: 'evergreen' | 'timely'; source: string; verifiedAt: string; expiresAt: string; angle: string; checks: string;
}

/** AI drafts from a research material: always 暫停, so nothing written by AI goes out before the owner read it.
 *  A post this account already has, word for word, is left out. */
export function addWrittenItems(ownerId: string, accountId: unknown, materialId: number, drafts: WrittenDraft[]): Result<number[]> {
  const target = targetAccount(ownerId, accountId);
  if ('error' in target) return target;
  const orm = getOrm();
  const have = new Set(orm.select({ key: i.textKey }).from(i).where(and(eq(i.ownerId, ownerId), eq(i.accountId, target.ok.id))).all().map(r => r.key));
  const now = Date.now();
  const rows = drafts.filter(d => d.text.trim()).flatMap(d => {
    const key = postKey(d.text, d.replies);
    if (have.has(key)) return [];
    have.add(key);
    const problem = whyNot(target.ok.id, target.ok.platform, d.text, 0, d.replies);
    return [{
      ownerId, accountId: target.ok.id, code: '', text: d.text.trim(), textKey: key, media: [], replies: d.replies, topic: termName(d.topic), strategies: strategyList(d.strategies),
      series: termName(d.series), seriesNumber: d.seriesNumber, emotion: str(d.emotion, 60), contentType: d.contentType, source: str(d.source, 2000),
      verifiedAt: d.verifiedAt, expiresAt: d.expiresAt, status: 'hold' as const, problem, materialId, origin: 'ai' as const, angle: str(d.angle, 200),
      checks: d.checks, createdAt: now, updatedAt: now,
    }];
  });
  const ids: number[] = [];
  orm.transaction(tx => { for (const row of rows) ids.push(tx.insert(i).values(row).returning({ id: i.id }).get().id); });
  rememberTerms(ownerId, rows);
  logAudit('library_written', `material=${materialId} added=${rows.length}`);
  return { ok: ids };
}

// ---------- edit ----------

export interface ItemPatch {
  text?: unknown; media?: unknown; replies?: unknown; status?: unknown; accountId?: unknown;
  topic?: unknown; strategies?: unknown; addStrategies?: unknown; removeStrategies?: unknown; series?: unknown; seriesNumber?: unknown;
  emotion?: unknown; contentType?: unknown; source?: unknown; verifiedAt?: unknown; expiresAt?: unknown;
}

/** Tags can change at any time; words, pictures, account and state only while the post is still in the library. */
function tagChanges(patch: ItemPatch): Result<Partial<typeof i.$inferInsert>> {
  const set: Partial<typeof i.$inferInsert> = {};
  if (patch.topic !== undefined) set.topic = termName(patch.topic);
  if (patch.series !== undefined) set.series = termName(patch.series);
  if (patch.seriesNumber !== undefined) set.seriesNumber = number(patch.seriesNumber);
  if (patch.strategies !== undefined) set.strategies = strategyList(patch.strategies);
  if (patch.emotion !== undefined) set.emotion = str(patch.emotion, 60);
  if (patch.source !== undefined) set.source = str(patch.source, 2000);
  if (patch.contentType !== undefined) {
    if (patch.contentType !== 'evergreen' && patch.contentType !== 'timely') return { error: '類型不對' };
    set.contentType = patch.contentType;
  }
  for (const key of ['verifiedAt', 'expiresAt'] as const) {
    if (patch[key] === undefined) continue;
    const day = cleanDay(str(patch[key], 20));
    if (patch[key] !== '' && !day) return { error: '日期要寫成 2026-12-24' };
    set[key] = day;
  }
  return { ok: set };
}

export function updateItems(ownerId: string, ids: number[], patch: ItemPatch): Result<{ changed: number; blocked: number; problem: string }> {
  const tags = tagChanges(patch);
  if ('error' in tags) return tags;
  if (patch.status !== undefined && patch.status !== 'ready' && patch.status !== 'hold') return { error: '狀態不對' };
  const media = patch.media === undefined ? undefined : validateOwnedMedia(ownerId, patch.media);
  if (media === null || media?.some(isVideoName)) return { error: '圖片不對，請重新上傳' };
  const text = patch.text === undefined ? undefined : fullText(patch.text);
  if (text && text.length > MAX_STORED_TEXT) return { error: '太長了' };
  if (text === '') return { error: '內容不能空白' };
  const replies = patch.replies === undefined ? undefined : validateReplies(patch.replies);
  if (replies && 'error' in replies) return replies;
  const target = patch.accountId === undefined ? null : targetAccount(ownerId, patch.accountId);
  if (target && 'error' in target) return target;
  const touchesPost = text !== undefined || media !== undefined || replies !== undefined || target !== null || patch.status !== undefined;
  const add = strategyList(patch.addStrategies), remove = new Set(strategyList(patch.removeStrategies));

  const orm = getOrm();
  const out = { changed: 0, blocked: 0, problem: '' };
  const wanted = new Set(ids);
  const rows = orm.select({ item: i, platform: a.platform, post: p.status, postText: p.text, postMedia: p.media, postReplies: p.replies }).from(i).leftJoin(a, eq(a.id, i.accountId)).leftJoin(p, eq(p.id, i.postId)).where(eq(i.ownerId, ownerId)).all()
    .filter(r => wanted.has(r.item.id));
  orm.transaction(tx => {
    for (const { item, platform, post, postText, postMedia, postReplies } of rows) {
      const inLibrary = item.postId === null;
      // 已撤下 → 可發/暫停 puts it back in the library
      const back = !inLibrary && post === 'cancelled' && patch.status !== undefined;
      if (touchesPost && !inLibrary && !back) { out.blocked++; continue; }
      const set: Partial<typeof i.$inferInsert> = { ...tags.ok, updatedAt: Date.now() };
      if (add.length || remove.size) set.strategies = strategyList([...(set.strategies ?? item.strategies), ...add]).filter(s => !remove.has(s));
      if (touchesPost) {
        const next = { // taken out of the queue: as it was edited there
          text: text ?? (back ? postText : null) ?? item.text, media: media ?? (back ? postMedia : null) ?? item.media,
          replies: replies ?? (back ? postReplies : null) ?? item.replies, accountId: target?.ok.id ?? item.accountId, platform: target?.ok.platform ?? platform };
        const problem = next.accountId === null || !next.platform ? '要選一個帳號'
          // a missing picture stays the problem until the post gets one, or is told to go without (status set by hand)
          : item.problem.startsWith('缺圖') && !media?.length && patch.status !== 'ready' ? item.problem
          : whyNot(next.accountId, next.platform, next.text, next.media.length, next.replies);
        // fixing what the system stopped it for lets it go again; a hold set by hand stays
        const status: LibraryStatus = problem ? 'hold' : (patch.status as LibraryStatus | undefined) ?? (item.problem ? 'ready' : item.status);
        Object.assign(set, { text: next.text, textKey: postKey(next.text, next.replies), media: next.media, replies: next.replies, accountId: next.accountId, problem, status, ...(back ? { postId: null } : {}) });
        if (problem) out.problem = problem;
      }
      tx.update(i).set(set).where(eq(i.id, item.id)).run();
      out.changed++;
    }
  });
  const set = tags.ok;
  rememberTerms(ownerId, [{ topic: set.topic, series: set.series, strategies: [...(set.strategies ?? []), ...add] }]);
  return { ok: out };
}

/** Takes a waiting post out of the queue and puts it back in the library as it is there now. */
function backToLibrary(ownerId: string, row: { id: number; postId: number; text: string; media: string[]; replies: string[] }, status: LibraryStatus): boolean {
  if (!cancelScheduledPost(ownerId, row.postId)) return false;
  getOrm().update(i).set({ postId: null, status, problem: '', text: row.text, textKey: postKey(row.text, row.replies), media: row.media, replies: row.replies, updatedAt: Date.now() }).where(eq(i.id, row.id)).run();
  return true;
}

/** The queue moved (a lower number a day, a longer gap) and a 時效文 now sits after its last day: back to the library.
 *  Only posts that follow the queue; a time picked by hand is the owner's call. */
export function pullOutdated(): number {
  const rows = getOrm().select({ id: i.id, ownerId: i.ownerId, postId: p.id, text: p.text, media: p.media, replies: p.replies, at: p.scheduledAt, contentType: i.contentType, verifiedAt: i.verifiedAt, expiresAt: i.expiresAt })
    .from(i).innerJoin(p, eq(p.id, i.postId)).where(and(eq(p.status, 'scheduled'), eq(p.queued, 1))).all();
  return rows.filter(r => notNow(r, r.at) && backToLibrary(r.ownerId, r, 'ready')).length;
}

/** 收回庫裡: out of the queue (not sent yet, or failed), on hold until it is let go again. */
export function recallItems(ownerId: string, ids: number[]): number {
  const orm = getOrm();
  const states: PostStatus[] = ['scheduled', 'failed'];
  const wanted = new Set(ids);
  const rows = orm.select({ id: i.id, postId: p.id, text: p.text, media: p.media, replies: p.replies }).from(i).innerJoin(p, eq(p.id, i.postId))
    .where(and(eq(i.ownerId, ownerId), inArray(p.status, states))).orderBy(desc(p.scheduledAt)).all().filter(r => wanted.has(r.id));
  return rows.filter(row => backToLibrary(ownerId, row, 'hold')).length;
}

/** Only posts that never went into the queue, or were taken out of it; the rest are history. */
export function deleteItems(ownerId: string, ids: number[]): number {
  const orm = getOrm();
  const wanted = new Set(ids);
  const rows = orm.select({ id: i.id }).from(i).leftJoin(p, eq(p.id, i.postId))
    .where(and(eq(i.ownerId, ownerId), or(isNull(i.postId), eq(p.status, 'cancelled')))).all().filter(r => wanted.has(r.id));
  orm.transaction(tx => { for (const { id } of rows) tx.delete(i).where(eq(i.id, id)).run(); });
  if (rows.length) logAudit('library_deleted', `count=${rows.length}`);
  return rows.length;
}
