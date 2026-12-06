import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { buildYouTubeAuthorizeUrl, youtubeRedirectUri } from '@/lib/youtube-oauth';

const YT_STATE_COOKIE = 'youtube-oauth-state';

export async function GET(req: NextRequest) {
  if (!requireUser(req)) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  const state = crypto.randomBytes(32).toString('base64url');
  const url = buildYouTubeAuthorizeUrl(state);
  if (!url) {
    return NextResponse.json({ error: '還沒設定 GOOGLE_CLIENT_ID 或 GOOGLE_CLIENT_SECRET', redirect_uri_expected: youtubeRedirectUri() }, { status: 400 });
  }
  const response = NextResponse.redirect(url, { status: 302 });
  response.cookies.set(YT_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth/youtube/callback',
    maxAge: 10 * 60,
  });
  return response;
}
