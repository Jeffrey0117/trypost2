import { getAccountToken, type AccountToken } from './accounts';
import { INSTAGRAM_GRAPH } from './instagram-oauth';
import { and, eq } from 'drizzle-orm';
import { getOrm, logAudit } from './db';
import { scheduledPosts, seenComments } from './schema';
import { accountOwner, notifyOwner } from './push';
import {
  alreadyRepliedTo, claimComment, commentMatches, finishComment, listEnabledRules, setRuleError, type AutoReplyRule,
} from './auto-reply-store';

// Every few minutes: read the newest comments on each account's latest posts and answer the ones a rule matches.
// Polling instead of webhooks keeps setup to "add the permission, re-authorise"; the cost is a few minutes' delay.
const THREADS_GRAPH = process.env.THREADS_GRAPH_URL || 'https://graph.threads.net/v1.0';
const IG_GRAPH = process.env.INSTAGRAM_GRAPH_URL || INSTAGRAM_GRAPH;
const POSTS_TO_WATCH = 6;
const MAX_REPLIES_PER_RUN = 20; // per rule, so a viral post cannot turn into a burst Meta flags as spam

interface Comment { id: string; text: string; username: string; timestamp: number }
type Graph = { ok: boolean; data: Record<string, unknown> };

async function call(url: URL, token: string, method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<Graph> {
  url.searchParams.set('access_token', token);
  const res = await fetch(url.toString(), {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  return { ok: res.ok, data: await res.json().catch(() => ({})) as Record<string, unknown> };
}

function errorOf(data: Record<string, unknown>, fallback: string): string {
  const err = data.error as { message?: string; error_user_msg?: string } | undefined;
  return err?.error_user_msg || err?.message || fallback;
}

const isPermissionError = (message: string) => /permission|scope|oauth|#10\b|#200|\(#3\)/i.test(message);
// Meta writes "+0000"; make it ISO so every runtime parses it.
const parseTime = (value: unknown) => typeof value === 'string' ? Date.parse(value.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')) : NaN;

async function latestPosts(account: AccountToken): Promise<string[]> {
  const graph = account.platform === 'instagram' ? IG_GRAPH : THREADS_GRAPH;
  const path = account.platform === 'instagram' ? 'media' : 'threads';
  const url = new URL(`${graph}/${account.userId}/${path}`);
  url.searchParams.set('fields', 'id');
  url.searchParams.set('limit', String(POSTS_TO_WATCH));
  const res = await call(url, account.token);
  if (!res.ok) throw new Error(errorOf(res.data, '讀不到貼文'));
  return ((res.data.data as { id?: string }[]) || []).map(p => p.id).filter((id): id is string => typeof id === 'string');
}

async function commentsOn(account: AccountToken, postId: string): Promise<Comment[]> {
  const instagram = account.platform === 'instagram';
  const url = new URL(`${instagram ? IG_GRAPH : THREADS_GRAPH}/${postId}/${instagram ? 'comments' : 'replies'}`);
  url.searchParams.set('fields', 'id,text,username,timestamp');
  url.searchParams.set('limit', '50');
  const res = await call(url, account.token);
  if (!res.ok) throw new Error(errorOf(res.data, '讀不到留言'));
  return ((res.data.data as Record<string, unknown>[]) || [])
    .map(c => ({ id: String(c.id ?? ''), text: typeof c.text === 'string' ? c.text : '', username: typeof c.username === 'string' ? c.username : '', timestamp: parseTime(c.timestamp) }))
    .filter(c => c.id && c.username && c.username !== account.username);
}

async function replyPublicly(account: AccountToken, commentId: string, text: string): Promise<string | null> {
  if (account.platform === 'instagram') {
    const url = new URL(`${IG_GRAPH}/${commentId}/replies`);
    url.searchParams.set('message', text);
    const res = await call(url, account.token, 'POST');
    return res.ok ? null : errorOf(res.data, 'IG 回覆失敗');
  }
  const create = new URL(`${THREADS_GRAPH}/${account.userId}/threads`);
  create.searchParams.set('media_type', 'TEXT');
  create.searchParams.set('text', text);
  create.searchParams.set('reply_to_id', commentId);
  const created = await call(create, account.token, 'POST');
  if (!created.ok || typeof created.data.id !== 'string') return errorOf(created.data, 'Threads 回覆失敗');
  const publish = new URL(`${THREADS_GRAPH}/${account.userId}/threads_publish`);
  publish.searchParams.set('creation_id', created.data.id);
  const published = await call(publish, account.token, 'POST');
  return published.ok ? null : errorOf(published.data, 'Threads 回覆失敗');
}

/** Instagram "private reply": a DM to the person who left the comment (allowed within 7 days of the comment). */
async function replyPrivately(account: AccountToken, commentId: string, text: string): Promise<string | null> {
  const url = new URL(`${IG_GRAPH}/${account.userId}/messages`);
  const res = await call(url, account.token, 'POST', { recipient: { comment_id: commentId }, message: { text } });
  return res.ok ? null : errorOf(res.data, 'IG 私訊失敗');
}

const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];

async function answer(rule: AutoReplyRule, account: AccountToken, comment: Comment): Promise<void> {
  const errors: string[] = [];
  let sentSomething = false;
  if (rule.replies.length) {
    const err = await replyPublicly(account, comment.id, pick(rule.replies));
    if (err) errors.push(`回覆：${err}`); else sentSomething = true;
  }
  if (rule.dm_text && account.platform === 'instagram') {
    const err = await replyPrivately(account, comment.id, rule.dm_text);
    if (err) errors.push(`私訊：${err}`); else sentSomething = true;
  }
  const status = errors.length === 0 ? 'sent' : sentSomething ? 'partial' : 'failed';
  finishComment(rule.id, comment.id, status, errors.join('；') || null);
  if (errors.some(isPermissionError)) throw new Error(errors.join('；'));
}

async function runRule(rule: AutoReplyRule): Promise<void> {
  const account = await getAccountToken(rule.account_id);
  if ('error' in account) { setRuleError(rule.id, account.error); return; }
  let replied = 0;
  try {
    // A rule made for one post watches only that post, once it has gone out.
    let postIds: string[];
    if (rule.post_id) {
      const post = getOrm().select({ threadsId: scheduledPosts.threadsId }).from(scheduledPosts)
        .where(and(eq(scheduledPosts.id, rule.post_id), eq(scheduledPosts.accountId, rule.account_id), eq(scheduledPosts.status, 'posted'))).get();
      if (!post?.threadsId) return;
      postIds = [post.threadsId];
    } else {
      postIds = await latestPosts(account);
    }
    for (const postId of postIds) {
      for (const comment of await commentsOn(account, postId)) {
        recordSeen(rule.account_id, comment);
        if (replied >= MAX_REPLIES_PER_RUN) return;
        if (!(comment.timestamp >= rule.active_since)) continue;
        if (!commentMatches(rule, comment.text)) continue;
        if (rule.once_per_user && alreadyRepliedTo(rule.id, comment.username)) {
          claimComment(rule.id, comment.id, comment.username, comment.text, 'skipped');
          continue;
        }
        if (!claimComment(rule.id, comment.id, comment.username, comment.text, 'pending')) continue;
        replied += 1;
        await answer(rule, account, comment);
      }
    }
    setRuleError(rule.id, null);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const text = isPermissionError(message) ? `@${account.username} 要重新授權才能自動回覆（到帳號頁按「重新授權」）` : message.slice(0, 300);
    // Tell the owner once, when the rule first breaks, not every few minutes.
    if (!rule.last_error) void notifyOwnerOfRule(rule.account_id, text);
    setRuleError(rule.id, text);
    logAudit('auto_reply_error', `rule=${rule.id} ${message.slice(0, 200)}`);
  }
}

async function notifyOwnerOfRule(accountId: number, text: string): Promise<void> {
  const owner = accountOwner(accountId);
  if (owner) await notifyOwner(owner, { title: '自動回覆停了', body: text, url: '/dashboard/auto-reply' });
}

/** Every comment we read (for the overview: comments vs replied, and when people comment). Duplicates ignored. */
function recordSeen(accountId: number, comment: Comment): void {
  if (!Number.isFinite(comment.timestamp)) return;
  getOrm().insert(seenComments).values({ accountId, commentId: comment.id, commentedAt: comment.timestamp, seenAt: Date.now() }).onConflictDoNothing().run();
}

let running = false;

export async function runAutoReplies(): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (const rule of listEnabledRules()) await runRule(rule);
  } finally {
    running = false;
  }
}
