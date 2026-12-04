import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import jwt from 'jsonwebtoken';
import * as bcrypt from 'bcryptjs';
import { getDb, initDB, logAudit } from './db';

const TOKEN_NAME = 'auth-token';

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('還沒設定 JWT_SECRET，先在 .env 填好再啟動。');
  return secret;
}

export function requireSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  try {
    const allowed = [process.env.NEXTAUTH_URL, process.env.APP_PUBLIC_URL].filter(Boolean).map(value => new URL(value as string).origin);
    return origin === req.nextUrl.origin || allowed.includes(origin);
  } catch {
    return false;
  }
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 12);
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

// Session v2: sub is the LetMeUse user id. Sessions from the old shared-password login (no v) are rejected.
const SESSION_VERSION = 2;
export type Role = 'admin' | 'user';
export type Session = { sub: string; role: Role };

export function createToken(sub: string, role: Role): string {
  return jwt.sign({ sub, role, v: SESSION_VERSION }, jwtSecret(), { algorithm: 'HS256', expiresIn: '8h' });
}

export function verifyToken(token: string): Session | null {
  try {
    const payload = jwt.verify(token, jwtSecret(), { algorithms: ['HS256'] }) as { sub?: unknown; role?: unknown; v?: unknown };
    if (payload.v !== SESSION_VERSION || typeof payload.sub !== 'string' || !payload.sub) return null;
    if (payload.role !== 'admin' && payload.role !== 'user') return null;
    return { sub: payload.sub, role: payload.role };
  } catch {
    return null;
  }
}

/** Admins only: the operator, decided by LetMeUse role "admin" or TRYPOST_ADMIN_USERS (LetMeUse user ids). */
export function isAdminIdentity(sub: string, lmuRole: unknown): boolean {
  const ids = (process.env.TRYPOST_ADMIN_USERS || '').split(',').map(s => s.trim()).filter(Boolean);
  return lmuRole === 'admin' || ids.includes(sub);
}

/** Any signed-in person. Data must still be scoped to session.sub. */
export function requireUser(req: NextRequest): Session | null {
  const token = req.cookies.get(TOKEN_NAME)?.value;
  return token ? verifyToken(token) : null;
}

/** Operator-only routes (global switches and the hidden upstream AI pages). */
export function requireAuth(req: NextRequest): Session | null {
  const session = requireUser(req);
  return session?.role === 'admin' ? session : null;
}

export async function getSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(TOKEN_NAME)?.value;
  if (!token) return null;
  return verifyToken(token);
}

export function setAuthCookie(token: string, response: NextResponse) {
  response.cookies.set(TOKEN_NAME, token, { httpOnly: true, path: '/', maxAge: 60 * 60 * 8, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
}

export function initDefaultUser() {
  initDB();
  const db = getDb();
  const existing = db.prepare('SELECT id FROM admin_credentials WHERE id = 1').get() as { id: number } | undefined;
  if (existing) return;
  const password = process.env.ADMIN_PASSWORD;
  if (!password || password.length < 16) throw new Error('.env 一定要設 ADMIN_PASSWORD，至少 16 個字元。');
  db.prepare('INSERT INTO admin_credentials (id, password_hash) VALUES (1, ?)').run(hashPassword(password));
  logAudit('admin_credential_initialized', 'single admin password initialized');
}