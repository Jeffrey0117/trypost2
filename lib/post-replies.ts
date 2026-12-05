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
