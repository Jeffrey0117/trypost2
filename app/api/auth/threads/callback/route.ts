import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { exchangeCodeForToken, exchangeLongLivedToken } from '@/lib/threads-oauth';
import { initDB, logAudit } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { upsertAccount } from '@/lib/accounts';
import { refreshProfile } from '@/lib/profiles';

const OAUTH_STATE_COOKIE = 'threads-oauth-state';

function validState(expected?: string, received?: string): boolean {
  if (!expected || !received) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function redirectDashboard(req: NextRequest, path: string): NextResponse {
  const origin = process.env.THREADS_OAUTH_REDIRECT_URI
    ? new URL(process.env.THREADS_OAUTH_REDIRECT_URI).origin
    : process.env.APP_PUBLIC_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000';
  const response = NextResponse.redirect(new URL(path, origin), { status: 302 });
  response.cookies.set(OAUTH_STATE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth/threads/callback',
    maxAge: 0,
  });
  return response;
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');
  const state = url.searchParams.get('state');
  const dashboard = '/dashboard/credentials';

  initDB();
  const session = requireUser(req);
  if (!session) return redirectDashboard(req, '/login');
  if (!validState(req.cookies.get(OAUTH_STATE_COOKIE)?.value, state ?? undefined)) {
    logAudit('threads_oauth_state_invalid', 'callback rejected');
    return redirectDashboard(req, `${dashboard}?oauth_error=invalid_state`);
  }

  if (error) {
    return redirectDashboard(req, `${dashboard}?oauth_error=${encodeURIComponent(error)}`);
  }
  if (!code) {
    return redirectDashboard(req, `${dashboard}?oauth_error=no_code`);
  }

  const initialToken = await exchangeCodeForToken(code);
  if ('error' in initialToken) {
    logAudit('threads_oauth_error', initialToken.error);
    return redirectDashboard(req, `${dashboard}?oauth_error=${encodeURIComponent(initialToken.error)}`);
  }
  const tokenRes = await exchangeLongLivedToken(initialToken.access_token);
  if ('error' in tokenRes || !tokenRes.expires_in) {
    const error = 'error' in tokenRes ? tokenRes.error : 'Threads 權杖沒有到期時間';
    logAudit('threads_oauth_error', error);
    return redirectDashboard(req, `${dashboard}?oauth_error=${encodeURIComponent(error)}`);
  }

  const expiresAt = Date.now() + tokenRes.expires_in * 1000;
  try {
    const meUrl = new URL('https://graph.threads.net/v1.0/me');
    meUrl.searchParams.set('fields', 'id,username');
    meUrl.searchParams.set('access_token', tokenRes.access_token);
    const meData = await (await fetch(meUrl.toString())).json() as { id?: string; username?: string };
    if (!meData.id || !meData.username) throw new Error('讀不到 Threads 帳號資料');
    const connected = upsertAccount(session.sub, { threadsUserId: meData.id, username: meData.username, token: tokenRes.access_token, expiresAt });
    await refreshProfile(connected.id);
  } catch (err) {
    const message = err instanceof Error ? err.message : '讀不到 Threads 帳號資料';
    logAudit('threads_oauth_error', message);
    return redirectDashboard(req, `${dashboard}?oauth_error=${encodeURIComponent(message)}`);
  }

  logAudit('threads_oauth_success', `token saved, expires_in=${tokenRes.expires_in ?? 'n/a'}`);
  return redirectDashboard(req, `${dashboard}?oauth_success=1`);
}
