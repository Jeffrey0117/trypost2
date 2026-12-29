import { and, eq } from 'drizzle-orm';
import { getOrm } from './db';
import type { Platform } from './accounts';
import { linksToReply } from './post-replies';
import { libraryItems as i } from './schema';
import { runClaude, type AiRunner } from './cards';
import { addWrittenItems, targetAccount, type WrittenDraft } from './library';
import { cleanResults, SIMILAR_CHECK, SOURCE_CHECK, TEASE_CHECK, withCheck, CHECKS, type CheckResult } from './library-checks';
import { similarToNew } from './library-similar';
import { listTerms, termName } from './library-terms';
import { getMaterial, MATERIAL_KINDS, OWN_KINDS, setAiState, writingNow, type Material } from './materials';

// AI 寫文: one research material → a few posts, each from a different angle, then a second Claude run checks them
// (the 12 checks of lib/library-checks.ts). Claude runs as `claude -p` on the owner's subscription, never a paid API.
// Everything lands in the 內容庫 as 暫停.

type Result<T> = { ok: T } | { error: string };
export const MAX_WRITE = 5;

export interface WriteOptions { count: number; accountId: number; topic: string; series: string; strategies: string[]; direction: string }

export function cleanOptions(raw: Record<string, unknown> | null): Result<WriteOptions> {
  const count = Number(raw?.count);
  if (!Number.isInteger(count) || count < 1 || count > MAX_WRITE) return { error: `一次寫 1 到 ${MAX_WRITE} 篇` };
  const accountId = Number(raw?.accountId);
  if (!Number.isInteger(accountId) || accountId <= 0) return { error: '請選一個帳號' };
  const strategies = (Array.isArray(raw?.strategies) ? raw.strategies : []).map(termName).filter(Boolean).slice(0, 10);
  const direction = typeof raw?.direction === 'string' ? raw.direction.trim().slice(0, 1000) : '';
  return { ok: { count, accountId, topic: termName(raw?.topic), series: termName(raw?.series), strategies, direction } };
}

const STYLE = `寫作風格（一定要照做）：
- 台灣繁體中文。語氣像一個真的對技術充滿興趣、長期研究網路商業的工程師，不是行銷公司或 AI 客服。
- 可以口語、有情緒、幽默、短句、自然換行，適量髒話也可以。
- 長短不固定。每篇的開頭、結構、結尾都要不一樣；不要固定條列。
- 不要大量制式 Emoji，不要寫成教科書，不要在最後補沒有意義的心得，不是每篇都要 CTA。
- 不要用破折號。
- 常見開場只是方向（例如「太爽了啦。」「我發現一招超神的。」「搞錯了，完全搞錯了。」「這東西居然免費。」），不要照抄。
- 常見結尾：「想看完整拆解的人底下加一」、一句有力的話、或直接結束。
- Threads 一篇最多 500 字，盡量遠低於這個長度。
- 不要直接宣稱自己很厲害，讓內容證明能力。

範例（看語氣，不要照抄）：
【CSS 神招系列 #001】

拜託每個做網頁的人一定要研究一下 clamp()。

以前光是一個標題的 RWD 字體大小，就可以寫好幾個 media query。

現在：

font-size: clamp(16px, 3vw, 32px);

一行。

真的就一行😂
---
想做網頁截圖功能的人，拜託先不要叫 AI 從頭開發。

GitHub 有一個叫 html2canvas 的專案，可以把網頁元素渲染成圖片。

做社群分享卡片、報表圖片、貼文產生器，都可以先研究這個。
---
網路上賺錢真的沒有那麼複雜。

但很多人還在等 AI 幫自己賺錢。

搞反了。

你要去幫 AI 找需求、找市場、找客人。`;

/** Where a link goes: Threads has replies for it, IG does not. */
const linkRule = (platform: Platform) => platform === 'threads'
  ? '網址規則：正文裡不要放網址。推薦工具、專案、教材時，把網址寫在 reply（會變成底下第一則留言）：先一句跟這篇有關、有內容的話，換行，再放網址。幾篇的 reply 不要用同一句，也不要只寫「連結在這」。不需要網址的文 reply 留空字串。'
  : '網址規則：需要網址時放在正文最後一行。';

function honesty(m: Material): string {
  return OWN_KINDS.includes(m.kind)
    ? '這份素材是作者本人的真實經歷或產品，可以用第一人稱講素材裡寫到的事，但不能加素材裡沒有的經歷、時間、數字或成果。'
    : '這份素材不是作者本人的經歷：不要寫「我做了／我花了三天／我現在睡不著」這種沒有根據的個人經歷、時間或情緒狀態，改寫成觀點、推薦或想像情境。數字、營收、案例只能用素材裡寫的，不能編。';
}

export function writePrompt(m: Material, o: WriteOptions, strategies: { name: string; note: string }[], already: string[], firstNumber: number | null, platform: Platform = 'threads'): string {
  const series = o.series && firstNumber !== null
    ? `這幾篇屬於「${o.series}」系列，第一行依序寫【${o.series} #${String(firstNumber).padStart(3, '0')}】、#${String(firstNumber + 1).padStart(3, '0')}…，每篇一個編號。`
    : '這幾篇不屬於系列，不要加【】系列抬頭。';
  const use = o.strategies.length
    ? `這次指定的策略：${o.strategies.join('、')}。每篇至少用其中一個，可以再混別的。`
    : '每篇自己從策略庫挑一到三個混用，幾篇之間的策略要錯開。';
  return `你是一個工程師的 Threads 寫手。根據下面的研究素材，寫 ${o.count} 篇角度完全不同的貼文。
不要把同一篇換句話說 ${o.count} 次：每篇要有實質不同的切入點（例如推薦、跟別的東西比較、背後的設計理念、怎麼整合、怎麼搭配 AI、商業價值）。

${STYLE}

${linkRule(platform)}

誠實規則：${honesty(m)}
${m.content_type === 'timely' ? '這是時效素材：不要寫「最新」「剛剛發布」這種會過期的字眼，除非素材的查證日期很近；寧可寫成不會過期的說法。' : ''}

研究素材（${MATERIAL_KINDS[m.kind]}）：
標題：${m.title}
${m.url ? `網址：${m.url}\n` : ''}筆記：
${m.notes || '（沒有筆記，只能用標題和網址裡確定的事實；不確定就不要寫細節）'}

${o.direction ? `作者這次的方向：${o.direction}\n` : ''}${series}
${use}

策略庫（名稱：用途）：
${strategies.map(s => `${s.name}：${s.note}`).join('\n')}

${already.length ? `這份素材已經寫過的文章（新寫的角度不能跟這些重複）：\n${already.map(t => `> ${t.replace(/\n+/g, ' ').slice(0, 200)}`).join('\n')}\n` : ''}
只回 JSON，不要加說明，格式：
{"posts":[{"angle":"這篇的切入點，十個字內","text":"貼文全文（換行用 \\n）",${platform === 'threads' ? '"reply":"第一則留言，沒有就空字串",' : ''}"strategies":["策略名稱"],"emotion":"一個詞","teases_next":false,"needs_source":false}]}
teases_next：這篇有沒有預告下一篇或「之後再寫」。needs_source：這篇有沒有素材筆記裡沒有、需要另外查證的事實或數字。`;
}

export interface Written { angle: string; text: string; replies: string[]; strategies: string[]; emotion: string; teasesNext: boolean; needsSource: boolean }

export function jsonIn(answer: string): Record<string, unknown> | null {
  const m = answer.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]) as Record<string, unknown>; } catch { return null; }
}

export function parseWritten(answer: string): Written[] {
  const got = jsonIn(answer);
  const list = Array.isArray(got?.posts) ? got.posts as Record<string, unknown>[] : [];
  return list.flatMap(p => {
    const words = (v: unknown) => (typeof v === 'string' ? v.replace(/\\n/g, '\n').trim() : '');
    const text = words(p?.text), reply = words(p?.reply);
    if (!text) return [];
    return [{
      angle: typeof p.angle === 'string' ? p.angle.trim().slice(0, 60) : '', text, replies: reply ? [reply] : [],
      strategies: (Array.isArray(p.strategies) ? p.strategies : []).map(termName).filter(Boolean).slice(0, 6),
      emotion: typeof p.emotion === 'string' ? p.emotion.trim().slice(0, 20) : '',
      teasesNext: p.teases_next === true, needsSource: p.needs_source === true,
    }];
  });
}

/** Claude does not always follow the link rule: a link left in the words moves to the reply; without replies (IG) it all becomes one text. */
export const placeLinks = (written: Written[], platform: Platform): Written[] => written.map(w => (
  platform === 'threads' ? { ...w, ...linksToReply(w.text, w.replies) } : { ...w, text: [w.text, ...w.replies].join('\n\n'), replies: [] }));

export function checkPrompt(m: Material, posts: Written[]): string {
  return `你是嚴格的社群內容編輯。下面是根據一份研究素材寫的 ${posts.length} 篇 Threads 貼文。逐篇檢查這 12 項，每項回 ok（true = 這項沒問題）和一句理由。
${CHECKS.map((c, n) => `${n + 1}. ${c}`).join('\n')}

判斷標準：
- 第 5 項：有「在這個數位時代」「總而言之」「讓我們一起」、制式條列、每段都 emoji 這類味道就是 false。
- 第 7 項：技術內容有錯、或你不確定是真的，就是 false，理由寫哪裡有問題。
- 第 9 項：${honesty(m)} 違反就是 false。
- 第 10 項：文章裡有素材筆記沒寫、需要另外查證的事實、數字或「最新」消息就是 false。
- 第 6、11 項系統會自己檢查，你回 true 就好。

素材：${m.title}${m.url ? `（${m.url}）` : ''}
筆記：
${m.notes || '（沒有筆記）'}

${posts.map((p, n) => `=== 第 ${n + 1} 篇 ===\n${p.text}${p.replies.map(r => `\n［底下第一則留言］\n${r}`).join('')}`).join('\n\n')}

只回 JSON，不要加說明：
{"posts":[{"checks":[{"ok":true,"note":"理由"}, …共 12 個]}]}`;
}

export function parseChecked(answer: string, count: number): CheckResult[][] {
  const list = Array.isArray(jsonIn(answer)?.posts) ? jsonIn(answer)!.posts as Record<string, unknown>[] : [];
  return Array.from({ length: count }, (_, n) => cleanResults(list[n]?.checks));
}

/** The next free number of a series (lowest unused above every number already there). */
function nextNumber(ownerId: string, series: string): number | null {
  if (!series) return null;
  return listTerms(ownerId).find(t => t.kind === 'series' && t.name === series)?.next_number ?? 1;
}

const head = (series: string, n: number) => `【${series} #${String(n).padStart(3, '0')}】`;

/** Claude was told to start at #told; another run took those numbers meanwhile, so the headers move to #now. */
export function renumber(written: Written[], series: string, told: number | null, now: number | null): Written[] {
  if (told === null || now === null || told === now) return written;
  return written.map((w, n) => ({ ...w, text: w.text.replace(head(series, told + n), head(series, now + n)) }));
}

function writtenBefore(ownerId: string, materialId: number): string[] {
  return getOrm().select({ text: i.text }).from(i).where(and(eq(i.ownerId, ownerId), eq(i.materialId, materialId))).all().map(r => r.text).slice(-20);
}

/** Drafts + checks → what goes into the library. The local checks (#6 similar, #11 teased post) replace Claude's. */
export function draftsFrom(ownerId: string, m: Material, o: WriteOptions, written: Written[], checks: CheckResult[][], firstNumber: number | null, now = Date.now()): WrittenDraft[] {
  const similar = similarToNew(ownerId, written.map(w => w.text), n => `這次寫的第 ${n + 1} 篇`);
  return written.map((w, n) => {
    const number = firstNumber === null ? null : firstNumber + n;
    let results = withCheck(checks[n], SIMILAR_CHECK, similar[n] ? { ok: false, note: similar[n] } : { ok: true, note: '庫裡沒有很像的' });
    const nextThere = number !== null && n < written.length - 1;
    results = withCheck(results, TEASE_CHECK, !w.teasesNext ? { ok: true, note: '沒有預告下一篇' }
      : nextThere ? { ok: true, note: `下一篇是 #${String(number! + 1).padStart(3, '0')}` }
      : { ok: false, note: '預告了下一篇，但庫裡還沒有，記得補寫' });
    if (w.needsSource && results[SOURCE_CHECK].ok) results = withCheck(results, SOURCE_CHECK, { ok: false, note: '寫文的 AI 說有要另外查證的事' });
    // anything that has to be checked first waits for a 查證日期, like any 時效文
    const needsCheck = !results[SOURCE_CHECK].ok;
    const timely = m.content_type === 'timely' || needsCheck;
    return {
      text: w.text, replies: w.replies, topic: o.topic || m.topic, strategies: w.strategies, series: number === null ? '' : o.series, seriesNumber: number, emotion: w.emotion,
      contentType: timely ? 'timely' : 'evergreen', source: m.url, verifiedAt: needsCheck ? '' : m.verified_at,
      expiresAt: m.expires_at, angle: w.angle, checks: JSON.stringify({ results, at: now }),
    };
  });
}

/** Starts in the background; the 素材庫 page polls the material's ai_status. */
export function startWriting(ownerId: string, materialId: number, o: WriteOptions, run: AiRunner = runClaude): Result<Promise<void>> {
  const m = getMaterial(ownerId, materialId);
  if (!m) return { error: '找不到這筆素材' };
  if (writingNow.has(materialId)) return { error: '這筆素材正在寫，等它寫完' };
  const target = targetAccount(ownerId, o.accountId);
  if ('error' in target) return target;
  const { platform } = target.ok;
  writingNow.add(materialId);
  setAiState(materialId, 'writing', `寫 ${o.count} 篇中…`);
  const job = (async () => {
    try {
      const strategies = listTerms(ownerId).filter(t => t.kind === 'strategy').map(t => ({ name: t.name, note: t.note }));
      const first = nextNumber(ownerId, o.series);
      const written = placeLinks(parseWritten(await run(writePrompt(m, o, strategies, writtenBefore(ownerId, materialId), first, platform))), platform).slice(0, o.count);
      if (!written.length) throw new Error('AI 回的格式不對，再按一次');
      setAiState(materialId, 'writing', `寫好 ${written.length} 篇，檢查中…`);
      const checks = parseChecked(await run(checkPrompt(m, written)), written.length);
      // from here to the insert nothing waits, so no other run can take the same numbers in between
      const fresh = getMaterial(ownerId, materialId); // dates may have changed while Claude wrote
      if (!fresh) throw new Error('素材在寫的時候被刪掉了');
      const now = nextNumber(ownerId, o.series);
      const added = addWrittenItems(ownerId, o.accountId, materialId, draftsFrom(ownerId, fresh, o, renumber(written, o.series, first, now), checks, now));
      if ('error' in added) throw new Error(added.error);
      setAiState(materialId, 'done', `寫好 ${added.ok.length} 篇，放在內容庫「暫停」，看過再放行`);
    } catch (e) {
      setAiState(materialId, 'error', e instanceof Error ? e.message.slice(0, 200) : 'AI 沒寫成');
    } finally {
      writingNow.delete(materialId);
    }
  })();
  return { ok: job };
}
