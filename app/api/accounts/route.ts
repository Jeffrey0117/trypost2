import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireAuth, requireSameOrigin } from '@/lib/auth';
import { listAccounts, removeAccount } from '@/lib/accounts';
import { getThreadsAppConfig } from '@/lib/threads-oauth';

export async function GET(req: NextRequest) {
  if (!requireAuth(req)) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  initDB();
  return NextResponse.json({ accounts: listAccounts(), appConfigured: getThreadsAppConfig() !== null });
}

export async function DELETE(req: NextRequest) {
  if (!requireAuth(req)) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const id = Number(req.nextUrl.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '帳號編號不對' }, { status: 400 });
  if (!removeAccount(id)) return NextResponse.json({ error: '找不到這個帳號' }, { status: 404 });
  return NextResponse.json({ success: true });
}
