import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { getOrm, logAudit } from './db';
import { ownsAccount } from './accounts';
import { autoReplyLog as log, autoReplyRules as r, scheduledPosts as p, threadsAccounts as a } from './schema';

// Auto-reply rules: "when someone comments on this account's posts (optionally containing a keyword), reply / DM them".
// Every query is scoped by owner. Only comments made after a rule was switched on are answered, never the backlog.

export const MAX_KEYWORDS = 20;
export const MAX_VARIANTS = 5;
const MAX_TEXT = 1000;

export interface AutoReplyRule {
  id: number;
  account_id: number;
  username: string;
  platform: 'threads' | 'instagram';
  enabled: boolean;
  keywords: string[];
  replies: string[];
  dm_text: string;
  once_per_user: boolean;
  last_error: string | null;
  active_since: number;
  /** Set when the rule is for one post only (made from the composer); null = every recent post of the account. */
  post_id: number | null;
  post_text: string | null;
}

/** A rule as the pages read it: with its account's name and, for a one-post rule, that post's words. */
const ruleFields = {
  id: r.id, account_id: r.accountId, username: a.username, platform: sql<'threads' | 'instagram'>`${a.platform}`, enabled: r.enabled,
  keywords: r.keywords, replies: r.replies, dm_text: r.dmText, once_per_user: r.oncePerUser, last_error: r.lastError, active_since: r.activeSince,
  post_id: r.postId, post_text: p.text,
};
const rules = () => getOrm().select(ruleFields).from(r).innerJoin(a, eq(a.id, r.accountId)).leftJoin(p, eq(p.id, r.postId));
const ruleOf = (ownerId: string, id: number) => and(eq(r.id, id), eq(r.ownerId, ownerId));

export function listRules(ownerId: string): AutoReplyRule[] {
  return rules().where(eq(r.ownerId, ownerId)).orderBy(asc(r.createdAt)).all();
}

/** Internal (runner only): every switched-on rule, all owners. */
export function listEnabledRules(): AutoReplyRule[] {
  return rules().where(eq(r.enabled, true)).all();
}

export interface RuleInput { id?: number; accountId: number; enabled: boolean; keywords: string[]; replies: string[]; dmText: string; oncePerUser: boolean; postId?: number }

const clean = (list: unknown, max: number, maxLen: number): string[] | null => {
  if (!Array.isArray(list)) return null;
  const items = list.filter((x): x is string => typeof x === 'string').map(x => x.trim()).filter(Boolean);
  if (items.length > max || items.some(x => [...x].length > maxLen)) return null;
  return [...new Set(items)];
};

export function parseRuleInput(body: Record<string, unknown> | null): RuleInput | { error: string } {
  if (!body) return { error: '資料格式不對' };
  const accountId = Number(body.accountId);
  const keywords = clean(body.keywords, MAX_KEYWORDS, 50);
  const replies = clean(body.replies, MAX_VARIANTS, MAX_TEXT);
  const dmText = typeof body.dmText === 'string' ? body.dmText.trim() : '';
  if (!Number.isInteger(accountId)) return { error: '選一個帳號' };
  if (!keywords) return { error: `關鍵字最多 ${MAX_KEYWORDS} 個、每個 50 字內` };
  if (!replies) return { error: `回覆最多 ${MAX_VARIANTS} 種說法、每種 ${MAX_TEXT} 字內` };
  if ([...dmText].length > MAX_TEXT) return { error: `私訊 ${MAX_TEXT} 字內` };
  if (replies.length === 0 && !dmText) return { error: '至少要填回覆或私訊其中一個' };
  const id = body.id === undefined || body.id === null ? undefined : Number(body.id);
  return { id, accountId, keywords, replies, dmText, enabled: body.enabled !== false, oncePerUser: body.oncePerUser !== false };
}

export function saveRule(ownerId: string, input: RuleInput): AutoReplyRule | { error: string } {
  if (!ownsAccount(ownerId, input.accountId)) return { error: '找不到這個帳號' };
  const orm = getOrm();
  const account = orm.select({ platform: a.platform }).from(a).where(eq(a.id, input.accountId)).get();
  if (account?.platform !== 'threads' && account?.platform !== 'instagram') return { error: '這個平台不能自動回覆' };
  const dmText = account.platform === 'instagram' ? input.dmText : '';
  if (input.replies.length === 0 && !dmText) return { error: 'Threads 不能私訊，要填公開回覆' };
  const now = Date.now();
  const values = { accountId: input.accountId, enabled: input.enabled, keywords: input.keywords, replies: input.replies, dmText, oncePerUser: input.oncePerUser };

  if (input.id === undefined) {
    const made = orm.insert(r).values({ ...values, ownerId, activeSince: now, createdAt: now, postId: input.postId ?? null }).returning({ id: r.id }).get();
    logAudit('auto_reply_created', `owner=${ownerId} rule=${made.id}`);
    return getRule(ownerId, made.id)!;
  }
  const before = getRule(ownerId, input.id);
  if (!before) return { error: '找不到這條規則' };
  // Switching back on starts fresh: comments that arrived while it was off are not answered.
  const activeSince = !before.enabled && input.enabled ? now : before.active_since;
  orm.update(r).set({ ...values, activeSince, lastError: null }).where(ruleOf(ownerId, input.id)).run();
  return getRule(ownerId, input.id)!;
}

export function getRule(ownerId: string, id: number): AutoReplyRule | null {
  return rules().where(ruleOf(ownerId, id)).get() ?? null;
}

/** The rule and its log go together, or neither does. */
export function deleteRule(ownerId: string, id: number): boolean {
  return getOrm().transaction(tx => {
    const gone = Number(tx.delete(r).where(ruleOf(ownerId, id)).run().changes) > 0;
    if (gone) tx.delete(log).where(eq(log.ruleId, id)).run();
    return gone;
  });
}

export interface ReplyLogEntry { id: number; rule_id: number; username: string; platform: string; commenter: string; comment_text: string; status: string; error: string | null; created_at: number }

export function listLog(ownerId: string, limit = 30): ReplyLogEntry[] {
  return getOrm().select({
    id: log.id, rule_id: log.ruleId, username: a.username, platform: a.platform, commenter: log.commenter, comment_text: log.commentText,
    status: log.status, error: log.error, created_at: log.createdAt,
  }).from(log).innerJoin(r, eq(r.id, log.ruleId)).innerJoin(a, eq(a.id, r.accountId))
    .where(and(eq(r.ownerId, ownerId), ne(log.status, 'skipped')))
    .orderBy(desc(log.createdAt))
    .limit(limit)
    .all();
}

/** Does this comment trigger the rule? No keywords = every comment. Any one keyword is enough, case-insensitive. */
export function commentMatches(rule: Pick<AutoReplyRule, 'keywords'>, text: string): boolean {
  if (rule.keywords.length === 0) return true;
  const lower = text.toLowerCase();
  return rule.keywords.some(k => lower.includes(k.toLowerCase()));
}

/** Claim a comment for a rule. False when it was already handled (the unique key makes this safe across overlapping runs). */
export function claimComment(ruleId: number, commentId: string, commenter: string, text: string, status: 'pending' | 'skipped'): boolean {
  const result = getOrm().insert(log).values({ ruleId, commentId, commenter, commentText: text.slice(0, 300), status, createdAt: Date.now() })
    .onConflictDoNothing().run();
  return Number(result.changes) > 0;
}

export function alreadyRepliedTo(ruleId: number, commenter: string): boolean {
  return Boolean(getOrm().select({ id: log.id }).from(log)
    .where(and(eq(log.ruleId, ruleId), eq(log.commenter, commenter), inArray(log.status, ['sent', 'pending', 'partial']))).get());
}

export function finishComment(ruleId: number, commentId: string, status: 'sent' | 'partial' | 'failed', error: string | null): void {
  getOrm().update(log).set({ status, error }).where(and(eq(log.ruleId, ruleId), eq(log.commentId, commentId))).run();
}

export function setRuleError(ruleId: number, error: string | null): void {
  getOrm().update(r).set({ lastError: error }).where(eq(r.id, ruleId)).run();
}

/** Per account: how many rules are switched on, and how many comments were answered in total. */
export function autoReplyStats(ownerId: string): { account_id: number; rules: number; replied: number }[] {
  return getOrm().select({
    account_id: r.accountId,
    // SQLite totals come back as BigInt; mapWith(Number) keeps them plain numbers (JSON cannot hold a BigInt)
    rules: sql<number>`SUM(CASE WHEN ${r.enabled} = 1 THEN 1 ELSE 0 END)`.mapWith(Number),
    // written out as auto_reply_rules.account_id: Drizzle prints ${r.accountId} without its table, and inside this
    // subquery that would mean r2 itself (every account would get the same total)
    // answered = sent or partly sent, by any of the account's rules (switched on or not)
    replied: sql<number>`(SELECT COUNT(*) FROM auto_reply_log l JOIN auto_reply_rules r2 ON r2.id = l.rule_id WHERE r2.account_id = auto_reply_rules.account_id AND l.status IN ('sent', 'partial'))`.mapWith(Number),
  }).from(r).where(eq(r.ownerId, ownerId)).groupBy(r.accountId).all();
}
