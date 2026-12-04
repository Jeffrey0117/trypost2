import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { buildInstagramAuthorizeUrl, instagramRedirectUri } from '@/lib/instagram-oauth';

const IG_STATE_COOKIE = 'instagram-oauth-state';

export async function GET(req: NextRequest) {
  if (!requireUser(req)) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  const state = crypto.randomBytes(32).toString('base64url');
  const url = buildInstagramAuthorizeUrl(state);
  if (!url) {
    return NextResponse.json({ error: '還沒設定 INSTAGRAM_APP_ID 或 INSTAGRAM_APP_SECRET', redirect_uri_expected: instagramRedirectUri() }, { status: 400 });
  }
  const response = NextResponse.redirect(url, { status: 302 });
  response.cookies.set(IG_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth/instagram/callback',
    maxAge: 10 * 60,
  });
  return response;
}
