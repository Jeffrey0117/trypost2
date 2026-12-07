import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { ownerEmojis } from '@/lib/emoji-usage';

export async function GET(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  initDB();
  return NextResponse.json({ emojis: ownerEmojis(session.sub) });
}
