import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { listAccounts, MAX_PERSONA_LENGTH, removeAccount, setPersona } from '@/lib/accounts';
import { getThreadsAppConfig } from '@/lib/threads-oauth';
import { getInstagramAppConfig, instagramRedirectUri } from '@/lib/instagram-oauth';

export async function GET(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  initDB();
  return NextResponse.json({
    accounts: listAccounts(session.sub),
    configured: { threads: getThreadsAppConfig() !== null, instagram: getInstagramAppConfig() !== null },
    instagramRedirectUri: instagramRedirectUri(),
  });
}

/** Body: { id, persona } */
export async function PATCH(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const body = await req.json().catch(() => null) as { id?: unknown; persona?: unknown } | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '帳號編號不對' }, { status: 400 });
  if (typeof body?.persona !== 'string' || [...body.persona].length > MAX_PERSONA_LENGTH) return NextResponse.json({ error: `人設最多 ${MAX_PERSONA_LENGTH} 字` }, { status: 400 });
  if (!setPersona(session.sub, id, body.persona.trim())) return NextResponse.json({ error: '找不到這個帳號' }, { status: 404 });
  return NextResponse.json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const id = Number(req.nextUrl.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '帳號編號不對' }, { status: 400 });
  if (!removeAccount(session.sub, id)) return NextResponse.json({ error: '找不到這個帳號' }, { status: 404 });
  return NextResponse.json({ success: true });
}
