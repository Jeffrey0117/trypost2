import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { listCards, removeCard } from '@/lib/cards';

// 圖卡: GET the list (no pictures, just who/title/status), DELETE ?id=

function guard(req: NextRequest, write: boolean): { owner?: string; res?: NextResponse } {
  const session = requireUser(req);
  if (!session) return { res: NextResponse.json({ error: '請先登入' }, { status: 401 }) };
  if (write && !requireSameOrigin(req)) return { res: NextResponse.json({ error: '請求格式不對' }, { status: 403 }) };
  initDB();
  return { owner: session.sub };
}

export async function GET(req: NextRequest) {
  const g = guard(req, false);
  if (!g.owner) return g.res!;
  return NextResponse.json({ cards: listCards(g.owner) });
}

export async function DELETE(req: NextRequest) {
  const g = guard(req, true);
  if (!g.owner) return g.res!;
  if (!removeCard(g.owner, Number(req.nextUrl.searchParams.get('id')))) return NextResponse.json({ error: '找不到這張圖卡' }, { status: 404 });
  return NextResponse.json({ success: true });
}
