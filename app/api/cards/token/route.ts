import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { inboxToken } from '@/lib/cards';

/** The 連線碼 the XCard userscript needs to send posts into this user's 圖卡 (made on first ask). */
export async function GET(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  initDB();
  return NextResponse.json({ token: inboxToken(session.sub) });
}
