import { getDb, logAudit } from './db';
import { ownsAccount } from './accounts';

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

interface RuleRow {
  id: number; account_id: number; username: string; platform: 'threads' | 'instagram'; enabled: number; keywords: string;
  replies: string; dm_text: string; once_per_user: number; last_error: string | null; active_since: number;
  post_id: number | null; post_text: string | null;
}

const parseList = (json: string): string[] => {
  try { const v = JSON.parse(json); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; }
};

const toRule = (row: RuleRow): AutoReplyRule => ({
  ...row,
  enabled: row.enabled === 1,
  once_per_user: row.once_per_user === 1,
  keywords: parseList(row.keywords),
  replies: parseList(row.replies),
});

const SELECT = `SELECT r.id, r.account_id, a.username, a.platform, r.enabled, r.keywords, r.replies, r.dm_text, r.once_per_user, r.last_error, r.active_since,
  r.post_id, (SELECT p.text FROM scheduled_posts p WHERE p.id = r.post_id) AS post_text
  FROM auto_reply_rules r JOIN threads_accounts a ON a.id = r.account_id`;

export function listRules(ownerId: string): AutoReplyRule[] {
  return (getDb().prepare(`${SELECT} WHERE r.owner_id = ? ORDER BY r.created_at`).all(ownerId) as unknown as RuleRow[]).map(toRule);
}

/** Internal (runner only): every switched-on rule, all owners. */
export function listEnabledRules(): AutoReplyRule[] {
  return (getDb().prepare(`${SELECT} WHERE r.enabled = 1`).all() as unknown as RuleRow[]).map(toRule);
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
  const db = getDb();
  const platform = (db.prepare('SELECT platform FROM threads_accounts WHERE id = ?').get(input.accountId) as { platform: string }).platform;
  const dmText = platform === 'instagram' ? input.dmText : '';
  if (input.replies.length === 0 && !dmText) return { error: 'Threads 不能私訊，要填公開回覆' };
  const now = Date.now();
  const values = [input.accountId, input.enabled ? 1 : 0, JSON.stringify(input.keywords), JSON.stringify(input.replies), dmText, input.oncePerUser ? 1 : 0];

  if (input.id === undefined) {
    const res = db.prepare(`INSERT INTO auto_reply_rules (account_id, enabled, keywords, replies, dm_text, once_per_user, owner_id, active_since, created_at, post_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...values, ownerId, now, now, input.postId ?? null);
    logAudit('auto_reply_created', `owner=${ownerId} rule=${res.lastInsertRowid}`);
    return getRule(ownerId, Number(res.lastInsertRowid))!;
  }
  const before = getRule(ownerId, input.id);
  if (!before) return { error: '找不到這條規則' };
  // Switching back on starts fresh: comments that arrived while it was off are not answered.
  const activeSince = !before.enabled && input.enabled ? now : before.active_since;
  db.prepare(`UPDATE auto_reply_rules SET account_id = ?, enabled = ?, keywords = ?, replies = ?, dm_text = ?, once_per_user = ?, active_since = ?, last_error = NULL
    WHERE id = ? AND owner_id = ?`).run(...values, activeSince, input.id, ownerId);
  return getRule(ownerId, input.id)!;
}

export function getRule(ownerId: string, id: number): AutoReplyRule | null {
  const row = getDb().prepare(`${SELECT} WHERE r.id = ? AND r.owner_id = ?`).get(id, ownerId) as unknown as RuleRow | undefined;
  return row ? toRule(row) : null;
}

export function deleteRule(ownerId: string, id: number): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM auto_reply_rules WHERE id = ? AND owner_id = ?').run(id, ownerId);
  if (res.changes > 0) db.prepare('DELETE FROM auto_reply_log WHERE rule_id = ?').run(id);
  return res.changes > 0;
}

export interface ReplyLogEntry { id: number; rule_id: number; username: string; platform: string; commenter: string; comment_text: string; status: string; error: string | null; created_at: number }

export function listLog(ownerId: string, limit = 30): ReplyLogEntry[] {
  return getDb().prepare(`SELECT l.id, l.rule_id, a.username, a.platform, l.commenter, l.comment_text, l.status, l.error, l.created_at
    FROM auto_reply_log l JOIN auto_reply_rules r ON r.id = l.rule_id JOIN threads_accounts a ON a.id = r.account_id
    WHERE r.owner_id = ? AND l.status != 'skipped' ORDER BY l.created_at DESC LIMIT ?`).all(ownerId, limit) as unknown as ReplyLogEntry[];
}

/** Does this comment trigger the rule? No keywords = every comment. Any one keyword is enough, case-insensitive. */
export function commentMatches(rule: Pick<AutoReplyRule, 'keywords'>, text: string): boolean {
  if (rule.keywords.length === 0) return true;
  const lower = text.toLowerCase();
  return rule.keywords.some(k => lower.includes(k.toLowerCase()));
}

/** Claim a comment for a rule. False when it was already handled (the unique key makes this safe across overlapping runs). */
export function claimComment(ruleId: number, commentId: string, commenter: string, text: string, status: 'pending' | 'skipped'): boolean {
  return getDb().prepare(`INSERT OR IGNORE INTO auto_reply_log (rule_id, comment_id, commenter, comment_text, status, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(ruleId, commentId, commenter, text.slice(0, 300), status, Date.now()).changes > 0;
}

export function alreadyRepliedTo(ruleId: number, commenter: string): boolean {
  return Boolean(getDb().prepare("SELECT 1 FROM auto_reply_log WHERE rule_id = ? AND commenter = ? AND status IN ('sent', 'pending', 'partial')").get(ruleId, commenter));
}

export function finishComment(ruleId: number, commentId: string, status: 'sent' | 'partial' | 'failed', error: string | null): void {
  getDb().prepare('UPDATE auto_reply_log SET status = ?, error = ? WHERE rule_id = ? AND comment_id = ?').run(status, error, ruleId, commentId);
}

export function setRuleError(ruleId: number, error: string | null): void {
  getDb().prepare('UPDATE auto_reply_rules SET last_error = ? WHERE id = ?').run(error, ruleId);
}

/** Per account: how many rules are switched on, and how many comments were answered in total. */
export function autoReplyStats(ownerId: string): { account_id: number; rules: number; replied: number }[] {
  return getDb().prepare(`SELECT r.account_id,
      SUM(CASE WHEN r.enabled = 1 THEN 1 ELSE 0 END) AS rules,
      (SELECT COUNT(*) FROM auto_reply_log l JOIN auto_reply_rules r2 ON r2.id = l.rule_id WHERE r2.account_id = r.account_id AND l.status IN ('sent', 'partial')) AS replied
    FROM auto_reply_rules r WHERE r.owner_id = ? GROUP BY r.account_id`).all(ownerId) as unknown as { account_id: number; rules: number; replied: number }[];
}
