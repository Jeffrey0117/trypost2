import crypto from 'node:crypto';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import { getOrm, logAudit } from './db';
import { scriptAccounts as sa, scriptProfiles as sp, threadsAccounts as a } from './schema';
import type { ScriptPlatform } from './script-platforms';

// 腳本發文的設定檔: one browser profile = one 連線碼. Only the code's hash is kept, so it is shown once, when made.
type Result<T> = { ok: T } | { error: string };
export interface ScriptProfile { id: number; name: string; connected: boolean; last_seen_at: number | null; accounts: { id: number; platform: string; username: string }[] }

const MAX_NAME = 40;
const TOKEN_PATTERN = /^[\w-]{40,64}$/;
const newToken = () => crypto.randomBytes(32).toString('base64url');
const hash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
const mine = (ownerId: string, id: number) => and(eq(sp.id, id), eq(sp.ownerId, ownerId));
const changed = (result: { changes: number | bigint }) => Number(result.changes) > 0;

export function listProfiles(ownerId: string): ScriptProfile[] {
  const orm = getOrm();
  const linked = orm.select({ profileId: sa.profileId, id: a.id, platform: a.platform, username: a.username })
    .from(sa).innerJoin(a, eq(a.id, sa.accountId)).where(eq(a.ownerId, ownerId)).all();
  return orm.select().from(sp).where(eq(sp.ownerId, ownerId)).orderBy(asc(sp.createdAt), asc(sp.id)).all().map(row => ({
    id: row.id, name: row.name, connected: row.tokenHash !== null, last_seen_at: row.lastSeenAt,
    accounts: linked.filter(l => l.profileId === row.id).map(({ id, platform, username }) => ({ id, platform, username })),
  }));
}

export function createProfile(ownerId: string, value: unknown): Result<{ id: number; token: string }> {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || [...name].length > MAX_NAME) return { error: `設定檔名稱要 1 到 ${MAX_NAME} 字` };
  const orm = getOrm();
  if (orm.select({ id: sp.id }).from(sp).where(and(eq(sp.ownerId, ownerId), eq(sp.name, name))).get()) return { error: '已經有同名的設定檔' };
  const token = newToken();
  const row = orm.insert(sp).values({ ownerId, name, tokenHash: hash(token), createdAt: Date.now() }).returning({ id: sp.id }).get();
  logAudit('script_profile_created', `owner=${ownerId} id=${row.id}`);
  return { ok: { id: row.id, token } };
}

/** A new code; the old one stops working at once. */
export function renewToken(ownerId: string, id: number): Result<{ id: number; token: string }> {
  const token = newToken();
  if (!changed(getOrm().update(sp).set({ tokenHash: hash(token) }).where(mine(ownerId, id)).run())) return { error: '找不到這個設定檔' };
  logAudit('script_token_renewed', `owner=${ownerId} id=${id}`);
  return { ok: { id, token } };
}

export function revokeToken(ownerId: string, id: number): Result<{ id: number }> {
  if (!changed(getOrm().update(sp).set({ tokenHash: null }).where(mine(ownerId, id)).run())) return { error: '找不到這個設定檔' };
  logAudit('script_token_revoked', `owner=${ownerId} id=${id}`);
  return { ok: { id } };
}

/** Whose code this is; also notes that the script was just heard from. */
export function profileOfToken(token: string, now = Date.now()): { id: number; ownerId: string } | null {
  if (!TOKEN_PATTERN.test(token)) return null;
  const orm = getOrm();
  const row = orm.select({ id: sp.id, ownerId: sp.ownerId }).from(sp).where(and(eq(sp.tokenHash, hash(token)), isNotNull(sp.tokenHash))).get();
  if (!row) return null;
  orm.update(sp).set({ lastSeenAt: now }).where(eq(sp.id, row.id)).run();
  return row;
}

/** Adds an account that is signed in inside that browser profile. No password: only its name, to check against. */
export function addScriptAccount(ownerId: string, platform: ScriptPlatform, value: unknown, profileId: number): Result<{ id: number }> {
  const handle = typeof value === 'string' ? value.trim().replace(/^@/, '').toLowerCase() : '';
  if (!/^[a-z0-9_.-]{1,50}$/.test(handle)) return { error: '填 Dcard 個人頁網址 @ 後面那串（英文、數字）' };
  const orm = getOrm();
  if (!orm.select({ id: sp.id }).from(sp).where(mine(ownerId, profileId)).get()) return { error: '找不到這個設定檔' };
  const taken = orm.select({ username: a.username }).from(sa).innerJoin(a, eq(a.id, sa.accountId))
    .where(and(eq(sa.profileId, profileId), eq(a.platform, platform))).get();
  if (taken) return { error: `這個設定檔已經有 @${taken.username}，一個設定檔只放一個帳號` };
  if (orm.select({ id: a.id }).from(a).where(and(eq(a.ownerId, ownerId), eq(a.platform, platform), eq(a.threadsUserId, handle))).get()) return { error: '這個帳號已經加過了' };
  const now = Date.now();
  // encrypted_token is NOT NULL for the API platforms; there is nothing to keep here
  const row = orm.insert(a).values({ ownerId, platform, threadsUserId: handle, username: handle, encryptedToken: '', expiresAt: null, createdAt: now, updatedAt: now }).returning({ id: a.id }).get();
  orm.insert(sa).values({ accountId: row.id, profileId }).run();
  logAudit('account_connected', `owner=${ownerId} ${platform} @${handle}`);
  return { ok: { id: row.id } };
}
