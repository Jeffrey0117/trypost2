import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { and, desc, eq } from 'drizzle-orm';
import { getOrm, getSetting, logAudit, setSetting } from './db';
import { cards as c } from './schema';

// 圖卡: the XCard userscript (on x.com) sends a post + its replies here with a per-user 連線碼.
// Claude (claude -p, the owner's subscription) writes the Chinese, the explanation boards and the caption;
// the 圖卡 page renders the carousel, and it goes out through the normal composer.

export interface Person { name: string; handle: string; likes: string | null; en: string; zh: string; time?: string; views?: string }
export interface Reply extends Person { reply?: Person }
export interface Board { heading: string; notes: string[] }
export interface CardData {
  series: string; title: string; op: Person; replies: Reply[]; explain: Board[];
  caption: string; source: string; sign: string;
  /** handle (no @) → small avatar as a data: URL */
  avatars: Record<string, string>;
}
export type CardStatus = 'new' | 'writing' | 'ready' | 'error';
export interface CardSummary { id: number; source_url: string; author: string; title: string; status: CardStatus; error: string; created_at: number }
export interface Card extends CardSummary { data: CardData }
type Result<T> = { ok: T } | { error: string };

const MAX_TEXT = 4000;
const MAX_REPLIES = 12;
const MAX_NOTES = 12;
const MAX_AVATAR = 200_000;
const MAX_AVATARS = 30;
const AI_TIMEOUT_MS = 5 * 60_000;

const str = (v: unknown, max = MAX_TEXT) => (typeof v === 'string' ? v : v == null ? '' : String(v)).replace(/\u0000/g, '').slice(0, max);
const optStr = (v: unknown, max = 40) => (v == null || v === '' ? null : str(v, max));

function cleanPerson(raw: unknown): Person | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const p: Person = { name: str(r.name, 80), handle: str(r.handle, 40), likes: optStr(r.likes), en: str(r.en), zh: str(r.zh) };
  if (r.time) p.time = str(r.time, 60);
  if (r.views) p.views = str(r.views, 60);
  return p;
}

/** Whatever the userscript (or the editor) sent → the shape the carousel renderer expects; null if unusable. */
export function cleanCardData(raw: unknown): CardData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const op = cleanPerson(r.op);
  if (!op || !(op.en || op.zh)) return null;
  const replies = (Array.isArray(r.replies) ? r.replies : []).slice(0, MAX_REPLIES).flatMap((x): Reply[] => {
    const p = cleanPerson(x);
    if (!p) return [];
    const sub = cleanPerson((x as Record<string, unknown>).reply);
    return [sub ? { ...p, reply: sub } : p];
  });
  const explain = (Array.isArray(r.explain) ? r.explain : []).slice(0, 4).flatMap((b): Board[] => {
    if (!b || typeof b !== 'object') return [];
    const x = b as Record<string, unknown>;
    return [{ heading: str(x.heading, 60), notes: (Array.isArray(x.notes) ? x.notes : []).slice(0, MAX_NOTES).map(n => str(n)) }];
  });
  const avatars: Record<string, string> = {};
  if (r.avatars && typeof r.avatars === 'object') {
    for (const [h, v] of Object.entries(r.avatars as Record<string, unknown>).slice(0, MAX_AVATARS)) {
      if (/^[\w]{1,30}$/.test(h) && typeof v === 'string' && /^data:image\/(png|jpe?g|webp|gif);base64,[\w+/=]+$/.test(v) && v.length <= MAX_AVATAR) avatars[h] = v;
    }
  }
  return {
    series: str(r.series, 40) || '看懂工程師推特', title: str(r.title, 200), op, replies, explain,
    caption: str(r.caption, 2200), source: str(r.source, 120), sign: str(r.sign, 40) || 'PooPi', avatars,
  };
}

// ---- 連線碼: one per user, pasted into the userscript once ----
const tokenKey = (owner: string) => `cards_token:${owner}`;
const ownerKey = (token: string) => `cards_owner:${token}`;

export function inboxToken(owner: string): string {
  const have = getSetting(tokenKey(owner));
  if (have) return have;
  const token = crypto.randomBytes(24).toString('base64url');
  setSetting(tokenKey(owner), token);
  setSetting(ownerKey(token), owner);
  return token;
}

export function ownerOfToken(token: string): string | null {
  if (!/^[\w-]{20,64}$/.test(token)) return null;
  const owner = getSetting(ownerKey(token));
  // the reverse entry must still match (a re-made code retires the old one)
  return owner && getSetting(tokenKey(owner)) === token ? owner : null;
}

// ---- rows ----
const parse = (text: string): CardData => cleanCardData(JSON.parse(text)) ?? ({} as CardData);
const writing = new Set<number>();
/** 'writing' only counts while this process is really writing it (a restart stops it halfway). */
const live = <T extends { id: number; status: CardStatus; error: string }>(row: T): T =>
  row.status === 'writing' && !writing.has(row.id) ? { ...row, status: 'error', error: '寫到一半中斷了，再按一次' } : row;
const summary = { id: c.id, source_url: c.sourceUrl, author: c.author, status: c.status, error: c.error, created_at: c.createdAt, data: c.data };

export function listCards(owner: string): CardSummary[] {
  return getOrm().select(summary).from(c).where(eq(c.ownerId, owner)).orderBy(desc(c.createdAt), desc(c.id)).all()
    .map(({ data, ...row }) => live({ ...row, title: parse(data).title || '' }));
}

export function getCard(owner: string, id: number): Card | null {
  const row = getOrm().select(summary).from(c).where(and(eq(c.id, id), eq(c.ownerId, owner))).get();
  if (!row) return null;
  const { data: text, ...rest } = row;
  const data = parse(text);
  return live({ ...rest, title: data.title, data });
}

export function addCard(owner: string, raw: unknown, sourceUrl: unknown, now = Date.now()): Result<number> {
  const data = cleanCardData(raw);
  if (!data) return { error: '資料不完整，至少要有主貼文' };
  const row = getOrm().insert(c).values({
    ownerId: owner, sourceUrl: str(sourceUrl, 500), author: data.op.name || data.op.handle,
    data: JSON.stringify(data), status: 'new', createdAt: now, updatedAt: now,
  }).returning({ id: c.id }).get();
  logAudit('card_added', str(sourceUrl, 200));
  return { ok: row.id };
}

export function saveCard(owner: string, id: number, raw: unknown, now = Date.now()): Result<true> {
  const data = cleanCardData(raw);
  if (!data) return { error: '資料格式不對' };
  const done = getOrm().update(c).set({ data: JSON.stringify(data), updatedAt: now }).where(and(eq(c.id, id), eq(c.ownerId, owner))).run();
  return Number(done.changes) > 0 ? { ok: true } : { error: '找不到這張圖卡' };
}

export function removeCard(owner: string, id: number): boolean {
  return Number(getOrm().delete(c).where(and(eq(c.id, id), eq(c.ownerId, owner))).run().changes) > 0;
}

function setStatus(id: number, status: CardStatus, error = '') {
  getOrm().update(c).set({ status, error, updatedAt: Date.now() }).where(eq(c.id, id)).run();
}

// ---- AI 寫 ----
export const AI_PROMPT = `你是「看懂工程師推特」系列的編輯。下面是一篇 X 貼文和熱門留言的 JSON（en 是英文原文，zh 是機器翻譯）。
請直接修改這份 JSON，整份回傳，只回 JSON，不要加說明：
1. title：一句吸睛的中文標題。
2. op.zh 和每則 replies[].zh（包含 reply.zh）：改成自然口語的台灣繁體中文，只留中文。每則用 **雙星號** 標出一個笑點或重點詞，當螢光筆。
3. explain[0]「這篇在說什麼」：用說故事的語氣寫 3 到 4 段，像這樣：「這篇的作者是 xxx，他是 xxx。他很看不慣 xxx，例如之前的 xxx。所以這篇的 xxx 是他創出來的，為了諷刺 xxx。」專有名詞用 **雙星號** 標重點。
4. explain[1]「留言在笑什麼」：每則留言寫一段，開頭用 <b>留言者名字</b>，解釋笑點、梗和縮寫。沒有留言就回空的 notes。
5. caption：Threads / IG 貼文文案。口語、有梗，第一句要抓眼球，結尾用一個問句引導留言，再加 3 到 5 個 hashtag。
6. 全部不要用破折號。不確定的事實不要編，寧可寫「看起來」。`;

/** The JSON Claude sees: everything but the avatars (pictures are not its job and only cost tokens). */
export function aiPrompt(data: CardData): string {
  const { avatars: _skip, ...text } = data;
  void _skip;
  return `${AI_PROMPT}\n\n${JSON.stringify({ ...text, explain: [{ heading: '這篇在說什麼', notes: [] }, { heading: '留言在笑什麼', notes: [] }] }, null, 2)}`;
}

/** Claude's answer → only the words go back in; who said what, likes and avatars stay as sent. */
export function mergeAi(data: CardData, answer: string): CardData | null {
  const m = answer.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let got: Record<string, unknown>;
  try { got = JSON.parse(m[0]); } catch { return null; }
  const op = (got.op ?? {}) as Record<string, unknown>;
  const replies = Array.isArray(got.replies) ? got.replies as Record<string, unknown>[] : [];
  const merged = cleanCardData({
    ...data,
    title: typeof got.title === 'string' ? got.title : data.title,
    caption: typeof got.caption === 'string' ? got.caption : data.caption,
    op: { ...data.op, zh: typeof op.zh === 'string' ? op.zh : data.op.zh },
    replies: data.replies.map((r, i) => {
      const g = replies[i] ?? {};
      const gr = (g.reply ?? {}) as Record<string, unknown>;
      return {
        ...r, zh: typeof g.zh === 'string' ? g.zh : r.zh,
        ...(r.reply ? { reply: { ...r.reply, zh: typeof gr.zh === 'string' ? gr.zh : r.reply.zh } } : {}),
      };
    }),
    explain: Array.isArray(got.explain) ? got.explain : data.explain,
  });
  return merged;
}

export type AiRunner = (prompt: string) => Promise<string>;

/** claude -p on this machine (the owner's subscription; no paid API). */
export const runClaude: AiRunner = prompt => new Promise((resolve, reject) => {
  const child = spawn('claude', ['-p'], { shell: true, windowsHide: true });
  let out = '';
  const timer = setTimeout(() => { child.kill(); reject(new Error('AI 太久沒回')); }, AI_TIMEOUT_MS);
  child.stdout.on('data', d => { out += d; });
  child.on('error', e => { clearTimeout(timer); reject(e); });
  child.on('close', code => { clearTimeout(timer); if (code === 0) resolve(out); else reject(new Error(`AI 沒寫成 (${code})`)); });
  child.stdin.end(prompt);
});

/** Starts the writing in the background; the page polls the card's status. */
export function startAiWrite(owner: string, id: number, run: AiRunner = runClaude): Result<true> {
  const card = getCard(owner, id);
  if (!card) return { error: '找不到這張圖卡' };
  if (writing.has(id)) return { ok: true };
  writing.add(id);
  setStatus(id, 'writing');
  void (async () => {
    try {
      const answer = await run(aiPrompt(card.data));
      const merged = mergeAi(card.data, answer);
      if (!merged) throw new Error('AI 回的格式不對，再按一次');
      getOrm().update(c).set({ data: JSON.stringify(merged), status: 'ready', error: '', updatedAt: Date.now() }).where(eq(c.id, id)).run();
    } catch (e) {
      setStatus(id, 'error', e instanceof Error ? e.message.slice(0, 200) : 'AI 沒寫成');
    } finally {
      writing.delete(id);
    }
  })();
  return { ok: true };
}
