import { getDb, logAudit } from './db';
import { decrypt, encrypt, shouldRefreshThreadsToken } from './threads-api';
import { refreshLongLivedToken } from './threads-oauth';

export interface ThreadsAccount {
  id: number;
  threads_user_id: string;
  username: string;
  expires_at: number | null;
  created_at: number;
  updated_at: number;
}

export function upsertAccount(input: { threadsUserId: string; username: string; token: string; expiresAt: number | null }): ThreadsAccount {
  const db = getDb();
  const now = Date.now();
  db.prepare(`
    INSERT INTO threads_accounts (threads_user_id, username, encrypted_token, expires_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(threads_user_id) DO UPDATE SET username = excluded.username, encrypted_token = excluded.encrypted_token,
      expires_at = excluded.expires_at, updated_at = excluded.updated_at
  `).run(input.threadsUserId, input.username, encrypt(input.token), input.expiresAt, now, now);
  logAudit('account_connected', `@${input.username}`);
  return getAccount(input.threadsUserId) as ThreadsAccount;
}

function getAccount(threadsUserId: string): ThreadsAccount | undefined {
  return getDb().prepare('SELECT id, threads_user_id, username, expires_at, created_at, updated_at FROM threads_accounts WHERE threads_user_id = ?')
    .get(threadsUserId) as ThreadsAccount | undefined;
}

export function listAccounts(): ThreadsAccount[] {
  return getDb().prepare('SELECT id, threads_user_id, username, expires_at, created_at, updated_at FROM threads_accounts ORDER BY created_at')
    .all() as unknown as ThreadsAccount[];
}

export function removeAccount(id: number): boolean {
  const db = getDb();
  const row = db.prepare('SELECT username FROM threads_accounts WHERE id = ?').get(id) as { username: string } | undefined;
  if (!row) return false;
  db.prepare("UPDATE scheduled_posts SET status = 'cancelled', error = ? WHERE account_id = ? AND status = 'scheduled'").run('帳號已移除', id);
  db.prepare('DELETE FROM threads_accounts WHERE id = ?').run(id);
  logAudit('account_removed', `@${row.username}`);
  return true;
}

/** Returns a usable access token for the account, refreshing it when it is close to expiry. */
export async function getAccountToken(id: number): Promise<{ token: string; threadsUserId: string; username: string } | { error: string }> {
  const db = getDb();
  const row = db.prepare('SELECT threads_user_id, username, encrypted_token, expires_at FROM threads_accounts WHERE id = ?')
    .get(id) as { threads_user_id: string; username: string; encrypted_token: string; expires_at: number | null } | undefined;
  if (!row) return { error: '找不到這個帳號，可能已經移除' };

  let token: string;
  try {
    token = decrypt(row.encrypted_token);
  } catch {
    return { error: '權杖解不開，請重新連線這個帳號' };
  }
  const base = { threadsUserId: row.threads_user_id, username: row.username };
  if (row.expires_at && row.expires_at <= Date.now()) return { error: `@${row.username} 的授權過期了，請重新連線` };
  if (!shouldRefreshThreadsToken(row.expires_at ?? undefined)) return { token, ...base };

  const refreshed = await refreshLongLivedToken(token);
  if ('error' in refreshed || !refreshed.access_token || !refreshed.expires_in) {
    logAudit('account_token_refresh_failed', `@${row.username}`);
    return { token, ...base };
  }
  const expiresAt = Date.now() + refreshed.expires_in * 1000;
  db.prepare('UPDATE threads_accounts SET encrypted_token = ?, expires_at = ?, updated_at = ? WHERE id = ?')
    .run(encrypt(refreshed.access_token), expiresAt, Date.now(), id);
  return { token: refreshed.access_token, ...base };
}
