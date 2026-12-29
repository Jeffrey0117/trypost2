// 串文: a post's own follow-up comments, sent right after it, each one under the one before (Threads only).
// Pure (no db), so the dashboard can use the same limits.
export const MAX_THREAD_REPLIES = 10;
export const MAX_REPLY_CHARS = 500;

/** Blank boxes are dropped; too many or too long is an error. */
export function validateReplies(input: unknown): string[] | { error: string } {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) return { error: '留言格式不對' };
  const replies = input.map(r => (typeof r === 'string' ? r.trim() : '')).filter(Boolean);
  if (replies.length > MAX_THREAD_REPLIES) return { error: `一篇最多接 ${MAX_THREAD_REPLIES} 則留言` };
  const tooLong = replies.findIndex(r => [...r].length > MAX_REPLY_CHARS);
  if (tooLong >= 0) return { error: `第 ${tooLong + 1} 則留言超過 ${MAX_REPLY_CHARS} 字` };
  return replies;
}

export function parseReplies(value: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** The sentence before a link nobody wrote one for. */
export const LINK_LEAD = '想看的從這裡進去：';
// a whole line that is a link, maybe with a bullet or a short label ("官網：https://…"); links inside a sentence or code are not
const LINK_LINE = /^\s*(?:[-*・•]\s*)?(?:[^\s:：]{1,12}\s*[:：]\s*)?https?:\/\/\S+\s*$/i;
const BARE = /^\s*(?:[-*・•]\s*)?https?:/i;
const LINKS = /https?:\/\/\S+/gi;
export const linksIn = (texts: string[]): string[] => texts.flatMap(t => t.match(LINKS) ?? []);

/** Threads: links do not sit in the post itself but in its first reply, after a sentence. Same result when run twice.
 *  Left as it was when nothing but the link would remain, or when it does not fit in the replies. */
export function linksToReply(text: string, replies: string[] = []): { text: string; replies: string[] } {
  const same = { text, replies };
  const lines = text.replace(/\r/g, '').split('\n');
  const isLink = lines.map(l => LINK_LINE.test(l));
  if (!isLink.includes(true)) return same;
  // "專案在這：" right above a link goes along with it
  const goes = lines.map((l, n) => isLink[n] || (isLink[n + 1] === true && /[:：]\s*$/.test(l)));
  const rest = lines.filter((_, n) => !goes[n]).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!rest) return same;
  // a bare link the replies already have is not said twice; one with words of its own always goes along
  const there = new Set(linksIn(replies));
  const again = (l: string, n: number) => BARE.test(l) && !(n > 0 && goes[n - 1] && !isLink[n - 1]) && linksIn([l]).every(u => there.has(u));
  const moved = lines.map((l, n) => (goes[n] && !again(l, n) ? l.trim() : '')).filter(Boolean);
  if (!moved.length) return { text: rest, replies };
  const [first, ...others] = replies;
  const joined = first ? `${first}\n${moved.join('\n')}` : '';
  const next = joined && [...joined].length <= MAX_REPLY_CHARS ? [joined, ...others]
    : [...replies, (BARE.test(moved[0]) ? [LINK_LEAD, ...moved] : moved).join('\n')];
  return 'error' in validateReplies(next) ? same : { text: rest, replies: next };
}
