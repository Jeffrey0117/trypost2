import { NextRequest, NextResponse } from 'next/server';
import { initDB, logAudit } from '@/lib/db';
import { createToken, isAdminIdentity, requireSameOrigin, requireUser, setAuthCookie } from '@/lib/auth';
import { verifyLetMeUseToken } from '@/lib/letmeuse';

/** Exchanges a LetMeUse access token (Authorization: Bearer) for this app's session cookie. */
export async function POST(req: NextRequest) {
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  const header = req.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  let claims;
  try {
    claims = await verifyLetMeUseToken(token);
  } catch (error) {
    logAudit('login_error', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: '暫時無法登入' }, { status: 500 });
  }
  if (!claims) return NextResponse.json({ error: '登入已失效，請重新登入' }, { status: 401 });

  initDB();
  const role = isAdminIdentity(claims.sub, claims.role) ? 'admin' : 'user';
  const response = NextResponse.json({ success: true, role });
  setAuthCookie(createToken(claims.sub, role), response);
  logAudit('login', `letmeuse user=${claims.sub} role=${role}`);
  return response;
}

/** Who is signed in (for the dashboard shell). */
export async function GET(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  return NextResponse.json({ sub: session.sub, role: session.role });
}
