import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { initDB, logAudit } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { upsertAccount } from '@/lib/accounts';
import { refreshProfile } from '@/lib/profiles';
import { exchangeInstagramCode, exchangeInstagramLongLived, fetchInstagramProfile, instagramRedirectUri } from '@/lib/instagram-oauth';

const IG_STATE_COOKIE = 'instagram-oauth-state';
const DASHBOARD = '/dashboard/credentials';

function validState(expected?: string, received?: string | null): boolean {
  if (!expected || !received) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function back(path: string): NextResponse {
  const response = NextResponse.redirect(new URL(path, new URL(instagramRedirectUri()).origin), { status: 302 });
  response.cookies.set(IG_STATE_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/auth/instagram/callback', maxAge: 0 });
  return response;
}

const fail = (message: string) => {
  logAudit('instagram_oauth_error', message);
  return back(`${DASHBOARD}?oauth_error=${encodeURIComponent(message)}&platform=instagram`);
};

export async function GET(req: NextRequest) {
  initDB();
  const session = requireUser(req);
  if (!session) return back('/login');
  const params = req.nextUrl.searchParams;
  if (!validState(req.cookies.get(IG_STATE_COOKIE)?.value, params.get('state'))) return back(`${DASHBOARD}?oauth_error=invalid_state&platform=instagram`);
  if (params.get('error')) return back(`${DASHBOARD}?oauth_error=${encodeURIComponent(params.get('error_reason') || params.get('error') || '')}&platform=instagram`);
  // Instagram appends "#_" to the code in some flows.
  const code = params.get('code')?.replace(/#_$/, '');
  if (!code) return fail('no_code');

  const short = await exchangeInstagramCode(code);
  if ('error' in short) return fail(short.error);
  const long = await exchangeInstagramLongLived(short.access_token);
  if ('error' in long || !long.expires_in) return fail('error' in long ? long.error : 'Instagram 權杖沒有到期時間');
  const profile = await fetchInstagramProfile(long.access_token);
  if ('error' in profile) return fail(profile.error);

  const connected = upsertAccount(session.sub, { platform: 'instagram', threadsUserId: profile.userId, username: profile.username, token: long.access_token, expiresAt: Date.now() + long.expires_in * 1000 });
  await refreshProfile(connected.id);
  return back(`${DASHBOARD}?oauth_success=1`);
}
