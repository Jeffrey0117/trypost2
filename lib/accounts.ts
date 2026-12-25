import { and, asc, desc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { getOrm, logAudit } from './db';
import { autoReplyRules, scheduledPosts, scriptAccounts, threadsAccounts as a } from './schema';
import { isScriptPlatform, SCRIPT_PLATFORMS, type ScriptPlatform } from './script-platforms';
import { decrypt, encrypt, shouldRefreshThreadsToken } from './threads-api';
import { refreshLongLivedToken } from './threads-oauth';
import { refreshInstagramToken } from './instagram-oauth';
import { youtubeAccessToken } from './youtube-oauth';

// Every account belongs to one signed-in person (owner_id = LetMeUse user id). Every query here is scoped by owner.
// The table is still called threads_accounts; it holds Instagram accounts too (threads_user_id = that platform's user id).

export type Platform = 'threads' | 'instagram' | 'youtube' | ScriptPlatform;
export const PLATFORMS: Platform[] = ['threads', 'instagram', 'youtube', ...SCRIPT_PLATFORMS];

export interface ThreadsAccount {
  id: number;
  platform: Platform;
  threads_user_id: string;
  username: string;
  display_name: string;
  avatar_url: string;
  /** The owner's own note: who this account is, its tone, what it posts. */
  persona: string;
  /** 一天幾篇、幾點: "12:00,20:00"; empty = defaults. */
  post_slots: string;
  /** 每隔 N 分鐘 mode; 0 = the daily 發文時段 above. */
  queue_gap: number;
  /** Never posts between these (minutes of day, Taipei) in 每隔 N mode. */
  quiet_start: number;
  quiet_end: number;
  /** Set when 成效 numbers can't be read (missing insights permission) — shown as 要重新授權. */
  stats_error: string;
  expires_at: number | null;
  created_at: number;
  updated_at: number;
}

/** Everything about an account except its token, named the way the pages and the API read it. */
const publicFields = {
  id: a.id, platform: a.platform, threads_user_id: a.threadsUserId, username: a.username, display_name: a.displayName, avatar_url: a.avatarUrl,
  persona: a.persona, post_slots: a.postSlots, queue_gap: a.queueGap, quiet_start: a.quietStart, quiet_end: a.quietEnd, stats_error: a.statsError,
  expires_at: a.expiresAt, created_at: a.createdAt, updated_at: a.updatedAt,
};
const mine = (ownerId: string, id: number) => and(eq(a.id, id), eq(a.ownerId, ownerId));
const changed = (result: { changes: number | bigint }) => Number(result.changes) > 0;

export const MAX_PERSONA_LENGTH = 2000;

export function upsertAccount(ownerId: string, input: { platform?: Platform; threadsUserId: string; username: string; token: string; expiresAt: number | null }): ThreadsAccount {
  const now = Date.now();
  const platform = input.platform ?? 'threads';
  // Reconnecting the same account keeps its row and settings; only the name, token and expiry are new.
  const account = getOrm().insert(a)
    .values({ ownerId, platform, threadsUserId: input.threadsUserId, username: input.username, encryptedToken: encrypt(input.token), expiresAt: input.expiresAt, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [a.ownerId, a.platform, a.threadsUserId],
      set: { username: sql`excluded.username`, encryptedToken: sql`excluded.encrypted_token`, expiresAt: sql`excluded.expires_at`, updatedAt: sql`excluded.updated_at`, statsError: '' },
    })
    .returning(publicFields)
    .get();
  logAudit('account_connected', `owner=${ownerId} ${platform} @${input.username}`);
  return account;
}

export function listAccounts(ownerId: string): ThreadsAccount[] {
  return getOrm().select(publicFields).from(a).where(eq(a.ownerId, ownerId)).orderBy(desc(a.platform), asc(a.createdAt)).all();
}

export function setPersona(ownerId: string, id: number, persona: string): boolean {
  return changed(getOrm().update(a).set({ persona, updatedAt: Date.now() }).where(mine(ownerId, id)).run());
}

/** 一天幾篇、幾點 for one account (stored as "09:00,13:00,21:00"); saving it switches the account back from 每隔 N. */
export function setPostSlots(ownerId: string, id: number, slots: string): boolean {
  return changed(getOrm().update(a).set({ postSlots: slots, queueGap: 0, updatedAt: Date.now() }).where(mine(ownerId, id)).run());
}

export function ownsAccount(ownerId: string, accountId: number): boolean {
  return Boolean(getOrm().select({ id: a.id }).from(a).where(mine(ownerId, accountId)).get());
}

export function removeAccount(ownerId: string, id: number): boolean {
  const orm = getOrm();
  const row = orm.select({ username: a.username, platform: a.platform }).from(a).where(mine(ownerId, id)).get();
  if (!row) return false;
  orm.update(scheduledPosts).set({ status: 'cancelled', error: '帳號已移除' })
    .where(and(eq(scheduledPosts.accountId, id), eq(scheduledPosts.status, 'scheduled'))).run();
  orm.delete(autoReplyRules).where(and(eq(autoReplyRules.accountId, id), eq(autoReplyRules.ownerId, ownerId))).run();
  orm.delete(scriptAccounts).where(eq(scriptAccounts.accountId, id)).run();
  orm.delete(a).where(mine(ownerId, id)).run();
  logAudit('account_removed', `owner=${ownerId} ${row.platform} @${row.username}`);
  return true;
}

export interface AccountToken { token: string; platform: Platform; userId: string; username: string }

/** Internal (publisher only): a usable access token for the account, refreshed when close to expiry. */
export async function getAccountToken(id: number): Promise<AccountToken | { error: string }> {
  const orm = getOrm();
  const row = orm.select({ platform: a.platform, userId: a.threadsUserId, username: a.username, encryptedToken: a.encryptedToken, expiresAt: a.expiresAt })
    .from(a).where(eq(a.id, id)).get();
  if (!row) return { error: '找不到這個帳號，可能已經移除' };
  if (isScriptPlatform(row.platform)) return { error: '這個帳號由瀏覽器腳本發文，沒有權杖' };

  let token: string;
  try {
    token = decrypt(row.encryptedToken);
  } catch {
    return { error: '權杖解不開，請重新連線這個帳號' };
  }
  const base = { platform: row.platform, userId: row.userId, username: row.username };
  // YouTube stores the refresh token; each use trades it for a one-hour access token.
  if (row.platform === 'youtube') {
    const access = await youtubeAccessToken(token);
    return 'error' in access ? { error: `@${row.username} ${access.error}` } : { token: access.access_token, ...base };
  }
  if (row.expiresAt && row.expiresAt <= Date.now()) return { error: `@${row.username} 的授權過期了，請重新連線` };
  if (!shouldRefreshThreadsToken(row.expiresAt ?? undefined)) return { token, ...base };

  const refreshed = row.platform === 'instagram' ? await refreshInstagramToken(token) : await refreshLongLivedToken(token);
  if ('error' in refreshed || !refreshed.access_token || !refreshed.expires_in) {
    logAudit('account_token_refresh_failed', `${row.platform} @${row.username}`);
    return { token, ...base };
  }
  const expiresAt = Date.now() + refreshed.expires_in * 1000;
  orm.update(a).set({ encryptedToken: encrypt(refreshed.access_token), expiresAt, updatedAt: Date.now() }).where(eq(a.id, id)).run();
  return { token: refreshed.access_token, ...base };
}

/**
 * Tokens only got refreshed when a post went out, so an account left idle for 60 days expired.
 * Run daily: renews every token that is inside the refresh window.
 */
export async function refreshExpiringTokens(): Promise<void> {
  const rows = getOrm().select({ id: a.id, expiresAt: a.expiresAt }).from(a).where(and(isNotNull(a.expiresAt), gt(a.expiresAt, Date.now()))).all();
  for (const row of rows) {
    if (row.expiresAt !== null && shouldRefreshThreadsToken(row.expiresAt)) await getAccountToken(row.id);
  }
}
