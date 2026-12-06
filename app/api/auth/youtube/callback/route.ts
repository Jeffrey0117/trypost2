import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { initDB, logAudit } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { upsertAccount } from '@/lib/accounts';
import { refreshProfile } from '@/lib/profiles';
import { exchangeYouTubeCode, fetchYouTubeChannel, youtubeRedirectUri } from '@/lib/youtube-oauth';

const YT_STATE_COOKIE = 'youtube-oauth-state';
const DASHBOARD = '/dashboard/credentials';

function validState(expected?: string, received?: string | null): boolean {
  if (!expected || !received) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function back(path: string): NextResponse {
  const response = NextResponse.redirect(new URL(path, new URL(youtubeRedirectUri()).origin), { status: 302 });
  response.cookies.set(YT_STATE_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/auth/youtube/callback', maxAge: 0 });
  return response;
}

const fail = (message: string) => {
  logAudit('youtube_oauth_error', message);
  return back(`${DASHBOARD}?oauth_error=${encodeURIComponent(message)}&platform=youtube`);
};

export async function GET(req: NextRequest) {
  initDB();
  const session = requireUser(req);
  if (!session) return back('/login');
  const params = req.nextUrl.searchParams;
  if (!validState(req.cookies.get(YT_STATE_COOKIE)?.value, params.get('state'))) return back(`${DASHBOARD}?oauth_error=invalid_state&platform=youtube`);
  if (params.get('error')) return fail(params.get('error') || '');
  const code = params.get('code');
  if (!code) return fail('no_code');

  const token = await exchangeYouTubeCode(code);
  if ('error' in token) return fail(token.error);
  if (!token.refresh_token) return fail('Google 沒給長期授權，到 Google 帳號移除 PooPi 的存取權後再連一次');
  const channel = await fetchYouTubeChannel(token.access_token);
  if ('error' in channel) return fail(channel.error);

  // The refresh token is what is kept; it does not expire on a timer, so expiresAt stays empty.
  const connected = upsertAccount(session.sub, { platform: 'youtube', threadsUserId: channel.id, username: channel.handle, token: token.refresh_token, expiresAt: null });
  await refreshProfile(connected.id);
  return back(`${DASHBOARD}?oauth_success=1`);
}
