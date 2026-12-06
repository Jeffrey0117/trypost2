import { getDb, logAudit } from './db';
import { decrypt, encrypt, shouldRefreshThreadsToken } from './threads-api';
import { refreshLongLivedToken } from './threads-oauth';
import { refreshInstagramToken } from './instagram-oauth';
import { youtubeAccessToken } from './youtube-oauth';

// Every account belongs to one signed-in person (owner_id = LetMeUse user id). Every query here is scoped by owner.
// The table is still called threads_accounts; it holds Instagram accounts too (threads_user_id = that platform's user id).

export type Platform = 'threads' | 'instagram' | 'youtube';
export const PLATFORMS: Platform[] = ['threads', 'instagram', 'youtube'];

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

const PUBLIC_COLUMNS = 'id, platform, threads_user_id, username, display_name, avatar_url, persona, post_slots, queue_gap, quiet_start, quiet_end, stats_error, expires_at, created_at, updated_at';
export const MAX_PERSONA_LENGTH = 2000;

export function upsertAccount(ownerId: string, input: { platform?: Platform; threadsUserId: string; username: string; token: string; expiresAt: number | null }): ThreadsAccount {
  const db = getDb();
  const now = Date.now();
  const platform = input.platform ?? 'threads';
  db.prepare(`
    INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, expires_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(owner_id, platform, threads_user_id) DO UPDATE SET username = excluded.username, encrypted_token = excluded.encrypted_token,
      expires_at = excluded.expires_at, updated_at = excluded.updated_at, stats_error = ''
  `).run(ownerId, platform, input.threadsUserId, input.username, encrypt(input.token), input.expiresAt, now, now);
  logAudit('account_connected', `owner=${ownerId} ${platform} @${input.username}`);
  return db.prepare(`SELECT ${PUBLIC_COLUMNS} FROM threads_accounts WHERE owner_id = ? AND platform = ? AND threads_user_id = ?`)
    .get(ownerId, platform, input.threadsUserId) as unknown as ThreadsAccount;
}

export function listAccounts(ownerId: string): ThreadsAccount[] {
  return getDb().prepare(`SELECT ${PUBLIC_COLUMNS} FROM threads_accounts WHERE owner_id = ? ORDER BY platform DESC, created_at`)
    .all(ownerId) as unknown as ThreadsAccount[];
}

export function setPersona(ownerId: string, id: number, persona: string): boolean {
  const result = getDb().prepare('UPDATE threads_accounts SET persona = ?, updated_at = ? WHERE id = ? AND owner_id = ?').run(persona, Date.now(), id, ownerId);
  return result.changes > 0;
}

/** 一天幾篇、幾點 for one account (stored as "09:00,13:00,21:00"); saving it switches the account back from 每隔 N. */
export function setPostSlots(ownerId: string, id: number, slots: string): boolean {
  const result = getDb().prepare('UPDATE threads_accounts SET post_slots = ?, queue_gap = 0, updated_at = ? WHERE id = ? AND owner_id = ?').run(slots, Date.now(), id, ownerId);
  return result.changes > 0;
}

export function ownsAccount(ownerId: string, accountId: number): boolean {
  return Boolean(getDb().prepare('SELECT 1 FROM threads_accounts WHERE id = ? AND owner_id = ?').get(accountId, ownerId));
}

export function removeAccount(ownerId: string, id: number): boolean {
  const db = getDb();
  const row = db.prepare('SELECT username, platform FROM threads_accounts WHERE id = ? AND owner_id = ?').get(id, ownerId) as { username: string; platform: string } | undefined;
  if (!row) return false;
  db.prepare("UPDATE scheduled_posts SET status = 'cancelled', error = ? WHERE account_id = ? AND status = 'scheduled'").run('帳號已移除', id);
  db.prepare('DELETE FROM auto_reply_rules WHERE account_id = ? AND owner_id = ?').run(id, ownerId);
  db.prepare('DELETE FROM threads_accounts WHERE id = ? AND owner_id = ?').run(id, ownerId);
  logAudit('account_removed', `owner=${ownerId} ${row.platform} @${row.username}`);
  return true;
}

export interface AccountToken { token: string; platform: Platform; userId: string; username: string }

/** Internal (publisher only): a usable access token for the account, refreshed when close to expiry. */
export async function getAccountToken(id: number): Promise<AccountToken | { error: string }> {
  const db = getDb();
  const row = db.prepare('SELECT platform, threads_user_id, username, encrypted_token, expires_at FROM threads_accounts WHERE id = ?')
    .get(id) as { platform: Platform; threads_user_id: string; username: string; encrypted_token: string; expires_at: number | null } | undefined;
  if (!row) return { error: '找不到這個帳號，可能已經移除' };

  let token: string;
  try {
    token = decrypt(row.encrypted_token);
  } catch {
    return { error: '權杖解不開，請重新連線這個帳號' };
  }
  const base = { platform: row.platform, userId: row.threads_user_id, username: row.username };
  // YouTube stores the refresh token; each use trades it for a one-hour access token.
  if (row.platform === 'youtube') {
    const access = await youtubeAccessToken(token);
    return 'error' in access ? { error: `@${row.username} ${access.error}` } : { token: access.access_token, ...base };
  }
  if (row.expires_at && row.expires_at <= Date.now()) return { error: `@${row.username} 的授權過期了，請重新連線` };
  if (!shouldRefreshThreadsToken(row.expires_at ?? undefined)) return { token, ...base };

  const refreshed = row.platform === 'instagram' ? await refreshInstagramToken(token) : await refreshLongLivedToken(token);
  if ('error' in refreshed || !refreshed.access_token || !refreshed.expires_in) {
    logAudit('account_token_refresh_failed', `${row.platform} @${row.username}`);
    return { token, ...base };
  }
  const expiresAt = Date.now() + refreshed.expires_in * 1000;
  db.prepare('UPDATE threads_accounts SET encrypted_token = ?, expires_at = ?, updated_at = ? WHERE id = ?')
    .run(encrypt(refreshed.access_token), expiresAt, Date.now(), id);
  return { token: refreshed.access_token, ...base };
}

/**
 * Tokens only got refreshed when a post went out, so an account left idle for 60 days expired.
 * Run daily: renews every token that is inside the refresh window.
 */
export async function refreshExpiringTokens(): Promise<void> {
  const rows = getDb().prepare('SELECT id, expires_at FROM threads_accounts WHERE expires_at IS NOT NULL AND expires_at > ?').all(Date.now()) as { id: number; expires_at: number }[];
  for (const row of rows) {
    if (shouldRefreshThreadsToken(row.expires_at)) await getAccountToken(row.id);
  }
}
