// The 12 quality checks every AI-written post gets (spec §14). Claude judges most of them; two are counted here,
// because the database knows better: #6 (similar to posts already there) and #11 (a teased next post exists).

export const CHECKS = [
  '有明確的知識點或觀點',
  '至少用了一個敘事策略',
  '開頭有吸引力',
  '沒有多餘、無力的結尾',
  '不像制式 AI 文案',
  '沒有跟現有文章高度重複',
  '技術資訊正確',
  '內容夠具體',
  '沒有捏造個人經歷或成果',
  '不用另外查證來源',
  '預告的下一篇已經有了',
  '值得讀者花時間讀',
] as const;
export const SIMILAR_CHECK = 5;
export const SOURCE_CHECK = 9;
export const TEASE_CHECK = 10;

export interface CheckResult { ok: boolean; note: string }
export interface Checks { results: CheckResult[]; at: number }

const clip = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Whatever Claude said for one post → exactly 12 results ("not judged" counts as a fail, so nothing passes by silence). */
export function cleanResults(raw: unknown): CheckResult[] {
  const list = Array.isArray(raw) ? raw : [];
  return CHECKS.map((_, n) => {
    const r = list[n] as Record<string, unknown> | undefined;
    if (!r || typeof r !== 'object' || typeof r.ok !== 'boolean') return { ok: false, note: 'AI 沒有判斷這一項' };
    return { ok: r.ok, note: clip(r.note) };
  });
}

export function parseChecks(text: string): Checks | null {
  if (!text) return null;
  try {
    const raw = JSON.parse(text) as { results?: unknown; at?: unknown };
    return { results: cleanResults(raw.results), at: Number(raw.at) || 0 };
  } catch {
    return null;
  }
}

export const passed = (c: Checks) => c.results.filter(r => r.ok).length;

export function withCheck(results: CheckResult[], n: number, result: CheckResult): CheckResult[] {
  return results.map((r, k) => (k === n ? result : r));
}
