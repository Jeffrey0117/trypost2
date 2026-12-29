// 內容庫的匯入格式 (pure): posts without dates.
//
//   ## POST-0001                    ← one post
//   topic: CSS                      ← tags, right under it, until the first empty line
//   strategies: 開源挖寶, 避免造輪子
//   image: images/01.png            ← none, or paths next to the .md (comma separated)
//   reply: 專案在這 https://…        ← the first reply under it (Threads)
//   (empty line)
//   the text …
//   ---
//
// or no headings at all: just the texts, separated by --- lines.
import type { Platform } from './accounts';
import type { ContentType } from './schema';
import { validateReplies } from './post-replies';

export interface LibraryDraft {
  code: string; text: string; topic: string; strategies: string[]; series: string; seriesNumber: number | null;
  emotion: string; contentType: ContentType; source: string; verifiedAt: string; expiresAt: string;
  images: string[]; replies: string[]; issues: string[];
}
export type MdFormat = 'timed' | 'library' | 'plain';

const POST = /^##\s+(POST-[\w-]+)\s*$/i;
const FIELD = /^([a-z][a-z_]*)\s*[:：]\s*(.*?)\s*$/i;
const RULE = /^\s*-{3,}\s*$/;
const SERIES_HEAD = /^【\s*(.+?)\s*[#＃]\s*0*(\d+)\s*】/;
const KEYS = ['topic', 'series', 'series_number', 'strategies', 'strategy', 'emotion', 'content_type', 'source', 'verified', 'verified_at', 'expires', 'expires_at', 'image', 'images', 'reply'] as const;
type Key = typeof KEYS[number];

const linesOf = (md: string) => md.replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n');

/** Which of the three import formats a .md is written in. */
export function detectFormat(md: string): MdFormat {
  const lines = linesOf(md);
  if (lines.some(l => POST.test(l))) return 'library';
  if (lines.some(l => /^#\s+\d{4}-\d{1,2}-\d{1,2}\s*$/.test(l) || /^##\s+(?:\d{4}-\d{1,2}-\d{1,2}\s+)?\d{1,2}:\d{2}\s*$/.test(l))) return 'timed';
  return 'plain';
}

/** YYYY-MM-DD for a real day ("2026/1/5" too), '' for anything else. */
export function cleanDay(value: string): string {
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value.trim());
  if (!m) return '';
  const day = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const back = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(back.getTime()) && back.toISOString().slice(0, 10) === day ? day : '';
}

export const splitList = (value: string) => [...new Set(value.split(/[,，、]/).map(s => s.trim()).filter(Boolean))];
const isNone = (value: string) => /^(none|無|沒有)?$/i.test(value);

/** What makes two posts the same: letters and digits only, so spacing, emoji and punctuation do not matter. */
export const normalizeText = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

function build(code: string, meta: Map<Key, string>, body: string[], issues: string[]): LibraryDraft {
  const get = (...keys: Key[]) => keys.map(k => meta.get(k)).find(v => v !== undefined) ?? '';
  const text = body.join('\n').trim();
  const head = SERIES_HEAD.exec(text);
  const series = get('series') || head?.[1] || '';
  const rawNumber = get('series_number') || (head && head[1] === series ? head[2] : '');
  const seriesNumber = /^\d+$/.test(rawNumber) ? Number(rawNumber) : null;
  if (rawNumber && seriesNumber === null) issues.push(`系列編號「${rawNumber}」不是數字`);
  const day = (value: string) => {
    const clean = cleanDay(value);
    // a wrong day stays as written, so it is seen as wrong instead of as 沒有到期日
    return clean || value;
  };
  const type = get('content_type').toLowerCase();
  const timely = /^(timely|時效|時效文|時效內容)$/.test(type);
  if (type && !timely && !/^(evergreen|常青|常青文|常青內容)$/.test(type)) issues.push(`content_type「${type}」不認得（evergreen 或 timely）`);
  const image = get('image', 'images');
  if (!text) issues.push('沒有正文');
  const reply = get('reply').replace(/\s+(https?:\/\/\S+)$/i, '\n$1'); // the link on its own line
  return {
    code, text, topic: get('topic'), strategies: splitList(get('strategies', 'strategy')), series, seriesNumber,
    emotion: get('emotion'), contentType: timely ? 'timely' : 'evergreen', source: get('source'),
    verifiedAt: day(get('verified_at', 'verified')), expiresAt: day(get('expires_at', 'expires')),
    images: isNone(image) ? [] : image.split(/[,，]/).map(s => s.trim()).filter(Boolean),
    replies: reply ? [reply] : [], issues,
  };
}

/** The tag lines at the top of a post, then its text. */
function readPost(code: string, lines: string[]): LibraryDraft {
  const meta = new Map<Key, string>();
  const issues: string[] = [];
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const start = i;
  for (; i < lines.length; i++) {
    const f = FIELD.exec(lines[i]);
    const key = f?.[1].toLowerCase();
    if (!f || !key) break;
    if ((KEYS as readonly string[]).includes(key)) meta.set(key as Key, f[2]);
    // an unknown word only counts as a tag line among real ones; "https://…" is text
    else if (i > start && !f[2].startsWith('//')) issues.push(`不認得「${key}」這一欄，沒有存`);
    else break;
  }
  const body = lines.slice(i);
  while (body.length && (!body[body.length - 1].trim() || RULE.test(body[body.length - 1]))) body.pop();
  return build(code, meta, body, issues);
}

export function parseLibraryMd(md: string): LibraryDraft[] {
  const posts: { code: string; lines: string[] }[] = [];
  for (const line of linesOf(md)) {
    const m = POST.exec(line);
    if (m) posts.push({ code: m[1].toUpperCase(), lines: [] });
    else posts[posts.length - 1]?.lines.push(line);
  }
  return posts.map(p => readPost(p.code, p.lines));
}

/** 只有正文: texts between --- lines. */
export function parsePlainMd(md: string): LibraryDraft[] {
  const parts: string[][] = [[]];
  for (const line of linesOf(md)) {
    if (RULE.test(line)) parts.push([]);
    else parts[parts.length - 1].push(line);
  }
  return parts.filter(p => p.some(l => l.trim())).map(p => build('', new Map(), p, []));
}

/** 查證日期 / 到期日 that is not a real day; '' = both fine. */
export function badDay(d: { verifiedAt: string; expiresAt: string }): string {
  if (d.verifiedAt && !cleanDay(d.verifiedAt)) return `查證日期「${d.verifiedAt}」要寫成 2026-12-24`;
  return d.expiresAt && !cleanDay(d.expiresAt) ? `到期日「${d.expiresAt}」要寫成 2026-12-24` : '';
}

/** What the import preview warns about while you edit; the server checks again when saving. */
export function draftProblem(d: { text: string; replies?: string[]; media: string[]; missing: string; verifiedAt: string; expiresAt: string }, platform: Platform = 'threads'): string {
  const max = platform === 'instagram' ? 2200 : 500;
  const length = [...d.text.trim()].length;
  if (!length) return '沒有正文';
  if (length > max) return `${length} 字，最多 ${max}`;
  if (d.missing) return `缺圖：${d.missing}`;
  const replies = validateReplies(d.replies);
  if ('error' in replies) return replies.error;
  if (replies.length && platform === 'instagram') return '接的留言只有 Threads 能發，IG 要先拿掉';
  if (platform === 'instagram' && !d.media.length) return 'IG 一定要有圖';
  return badDay(d);
}
