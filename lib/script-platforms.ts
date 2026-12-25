// 腳本發文: sites with no posting API. A userscript in the owner's signed-in browser does the posting; the server only
// hands out the job and keeps the result. Pure (no database), so the pages can use it too.
export const SCRIPT_PLATFORMS = ['dcard'] as const;
export type ScriptPlatform = typeof SCRIPT_PLATFORMS[number];

export const isScriptPlatform = (value: unknown): value is ScriptPlatform =>
  typeof value === 'string' && (SCRIPT_PLATFORMS as readonly string[]).includes(value);

export const MAX_TITLE = 80;
export const MAX_BOARD = 40;

const oneLine = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** The two fields these sites need on top of the words. */
export function parsePostExtras(title: unknown, board: unknown): { title: string; board: string } | { error: string } {
  const t = oneLine(title);
  const b = oneLine(board);
  if (!t) return { error: 'Dcard 要填標題' };
  if ([...t].length > MAX_TITLE) return { error: `標題最多 ${MAX_TITLE} 字` };
  if (!b) return { error: 'Dcard 要填看板' };
  if ([...b].length > MAX_BOARD) return { error: `看板名稱最多 ${MAX_BOARD} 字` };
  return { title: t, board: b };
}

/** An article's own address, cleaned; null when the link is anything else. */
export function articleUrl(platform: ScriptPlatform, value: unknown): { id: string; url: string } | null {
  if (platform !== 'dcard' || typeof value !== 'string') return null;
  const m = /^https:\/\/www\.dcard\.tw\/f\/([\w-]{1,60})\/p\/(\d{1,20})(?:[/?#].*)?$/.exec(value.trim());
  return m ? { id: m[2], url: `https://www.dcard.tw/f/${m[1]}/p/${m[2]}` } : null;
}
