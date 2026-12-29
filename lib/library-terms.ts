import { and, asc, eq, sql } from 'drizzle-orm';
import { getOrm, getSetting, setSetting } from './db';
import { libraryItems as i, libraryTerms as t, type TermKind } from './schema';

// 主題 / 策略 / 系列 / 發文形式: the owner's own lists. The ones below are only a start, put in once.

export const TERM_KINDS: TermKind[] = ['topic', 'strategy', 'series', 'form'];
const MAX_NAME = 60;
const MAX_NOTE = 300;
type Result<T> = { ok: T } | { error: string };

const SEED: Record<'topic' | 'strategy', [string, string][]> = {
  topic: [
    ['網頁開發', 'HTML、CSS、JavaScript、框架、API、資料庫、效能、架構'],
    ['工具與開源專案', '不要重複造輪子，先研究別人的成果'],
    ['AI 開發與自動化', 'Vibe Coding、Claude Code、Agent、工作流'],
    ['網路賺錢', 'SEO、工具網站、SaaS、接案、商業模式'],
    ['個人觀點與碎碎念', '有思考過程、發現、情緒、觀點與結論'],
  ],
  strategy: [
    ['興奮失控', '讓讀者感受到發現新東西的興奮'], ['半夜頓悟', '展現對技術與點子的狂熱'], ['經驗背書', '透過真實經驗建立專業形象'],
    ['系列識別', '建立固定內容品牌'], ['開源挖寶', '讓讀者獲得實用資源'], ['認知攻擊', '挑戰讀者原本的觀念'],
    ['術語轟炸', '展示技術深度與研究方向'], ['權威推薦', '推薦值得研究的人物與教材'], ['風口宣告', '製造時代參與感'],
    ['降低門檻', '讓讀者覺得自己也做得到'], ['成績證據', '用真實案例證明機會存在'], ['機會揭露', '讓讀者發現值得研究的商機'],
    ['全民推薦', '鼓勵讀者立即嘗試'], ['自信展示', '自然呈現個人能力'], ['未來想像', '描述令人嚮往的使用情境'],
    ['免費資源', '提高收藏價值'], ['連載預告', '建立後續追蹤動機'], ['留言誘因', '鼓勵讀者參與'],
    ['身分反差', '利用不同身分產生敘事張力'], ['荒謬幽默', '增加記憶點'], ['視覺證據', '透過圖片或實際成果建立可信度'],
    ['極端主張', '建立鮮明的個人觀點'], ['避免造輪子', '推廣現有技術資源'], ['慾望具象化', '把抽象好處轉換成具體生活場景'],
  ],
};

// 發文形式 came later than the other two, so it has its own "put in once" mark. Posts are not tagged with one yet.
const FORMS: [string, string][] = [
  ['圖片出題＋遮住答案', '圖：一題四個選項。主文：一句話，最後一行 #[話題]。第一則留言：正解和每個選項的說明，每行用 ||兩條直線|| 包起來遮住。適合字音、錯別字、觀念題，各科都能用。'],
  ['單字填空', '圖：只露單字開頭幾個字母，其他用底線，下面放詞性、中文、出處（例如 109 學測）。主文：一句挑戰。第一則留言：完整單字、中文、例句和翻譯，最後可以帶到整理好的單字表。'],
  ['主文講完、網址放留言', '主文把重點講完，不放網址。第一則留言用一句有內容的話帶出網址，每篇寫不一樣的。適合工具推薦。'],
];

export interface Term { id: number; kind: TermKind; name: string; note: string; used: number; next_number: number | null }

function seedForms(ownerId: string): void {
  const key = `library_forms_seeded:${ownerId}`;
  if (getSetting(key)) return;
  getOrm().insert(t).values(FORMS.map(([name, note]) => ({ ownerId, kind: 'form' as const, name, note, createdAt: Date.now() }))).onConflictDoNothing().run();
  setSetting(key, '1');
}

function seedOnce(ownerId: string): void {
  const key = `library_seeded:${ownerId}`;
  if (getSetting(key)) return;
  const now = Date.now();
  const rows = (['topic', 'strategy'] as const).flatMap(kind => SEED[kind].map(([name, note]) => ({ ownerId, kind, name, note, createdAt: now })));
  getOrm().insert(t).values(rows).onConflictDoNothing().run();
  setSetting(key, '1');
}

/** How many posts carry each name, per kind, and the highest number of each series. */
function usage(ownerId: string) {
  const used = { topic: new Map<string, number>(), strategy: new Map<string, number>(), series: new Map<string, number>(), form: new Map<string, number>() };
  const top = new Map<string, number>();
  const bump = (m: Map<string, number>, name: string) => m.set(name, (m.get(name) ?? 0) + 1);
  for (const row of getOrm().select({ topic: i.topic, strategies: i.strategies, series: i.series, n: i.seriesNumber }).from(i).where(eq(i.ownerId, ownerId)).all()) {
    if (row.topic) bump(used.topic, row.topic);
    row.strategies.forEach(s => bump(used.strategy, s));
    if (row.series) { bump(used.series, row.series); top.set(row.series, Math.max(top.get(row.series) ?? 0, row.n ?? 0)); }
  }
  return { used, top };
}

export function listTerms(ownerId: string): Term[] {
  seedOnce(ownerId);
  seedForms(ownerId);
  const { used, top } = usage(ownerId);
  return getOrm().select({ id: t.id, kind: t.kind, name: t.name, note: t.note }).from(t).where(eq(t.ownerId, ownerId)).orderBy(asc(t.id)).all()
    .map(r => ({ ...r, used: used[r.kind].get(r.name) ?? 0, next_number: r.kind === 'series' ? (top.get(r.name) ?? 0) + 1 : null }));
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** A strategy list is typed with commas, so a name cannot hold one. */
export const termName = (v: unknown) => clean(v, MAX_NAME).replace(/[,，、]/g, ' ').trim();

export function addTerm(ownerId: string, kind: unknown, rawName: unknown, note: unknown = ''): Result<number> {
  const name = termName(rawName);
  if (!TERM_KINDS.includes(kind as TermKind)) return { error: '不認得這種標籤' };
  if (!name) return { error: '要給一個名字' };
  const row = getOrm().insert(t).values({ ownerId, kind: kind as TermKind, name, note: clean(note, MAX_NOTE), createdAt: Date.now() })
    .onConflictDoNothing().returning({ id: t.id }).get();
  return row ? { ok: row.id } : { error: `已經有「${name}」` };
}

/** Tags used by posts that are not in the lists yet (an import brings its own). */
export function rememberTerms(ownerId: string, posts: { topic?: string; strategies?: string[]; series?: string }[]): void {
  const now = Date.now();
  const wanted = new Map<string, { ownerId: string; kind: TermKind; name: string; createdAt: number }>();
  const want = (kind: TermKind, name: string | undefined) => { if (name) wanted.set(`${kind}|${name}`, { ownerId, kind, name, createdAt: now }); };
  for (const post of posts) {
    want('topic', post.topic);
    want('series', post.series);
    post.strategies?.forEach(s => want('strategy', s));
  }
  for (const row of wanted.values()) getOrm().insert(t).values(row).onConflictDoNothing().run();
}

const mine = (ownerId: string, id: number) => and(eq(t.id, id), eq(t.ownerId, ownerId));

/** A new name changes every post that carries the old one. */
export function updateTerm(ownerId: string, id: number, patch: { name?: unknown; note?: unknown }): Result<true> {
  const orm = getOrm();
  const old = orm.select().from(t).where(mine(ownerId, id)).get();
  if (!old) return { error: '找不到這個標籤' };
  const name = patch.name === undefined ? old.name : termName(patch.name);
  if (!name) return { error: '要給一個名字' };
  if (name !== old.name && orm.select({ id: t.id }).from(t).where(and(eq(t.ownerId, ownerId), eq(t.kind, old.kind), eq(t.name, name))).get()) return { error: `已經有「${name}」` };
  orm.transaction(tx => {
    tx.update(t).set({ name, ...(patch.note === undefined ? {} : { note: clean(patch.note, MAX_NOTE) }) }).where(mine(ownerId, id)).run();
    if (name === old.name) return;
    if (old.kind === 'topic') tx.update(i).set({ topic: name }).where(and(eq(i.ownerId, ownerId), eq(i.topic, old.name))).run();
    else if (old.kind === 'series') tx.update(i).set({ series: name }).where(and(eq(i.ownerId, ownerId), eq(i.series, old.name))).run();
    else if (old.kind === 'strategy') {
      const rows = tx.select({ id: i.id, strategies: i.strategies }).from(i).where(and(eq(i.ownerId, ownerId), sql`instr(${i.strategies}, ${JSON.stringify(old.name)}) > 0`)).all();
      for (const row of rows) tx.update(i).set({ strategies: row.strategies.map(s => (s === old.name ? name : s)) }).where(eq(i.id, row.id)).run();
    }
  });
  return { ok: true };
}

export function removeTerm(ownerId: string, id: number): Result<true> {
  const term = listTerms(ownerId).find(x => x.id === id);
  if (!term) return { error: '找不到這個標籤' };
  if (term.used) return { error: `還有 ${term.used} 篇在用「${term.name}」，先把那些改掉` };
  getOrm().delete(t).where(mine(ownerId, id)).run();
  return { ok: true };
}
