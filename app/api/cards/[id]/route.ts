import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { getCard, saveCard, startAiWrite } from '@/lib/cards';

// One 圖卡: GET it whole (with avatars), PUT { data } to save edits, POST to let AI write it (runs in the background; poll GET).

async function owned(req: NextRequest, params: Promise<{ id: string }>, write: boolean): Promise<{ owner?: string; id?: number; res?: NextResponse }> {
  const session = requireUser(req);
  if (!session) return { res: NextResponse.json({ error: '請先登入' }, { status: 401 }) };
  if (write && !requireSameOrigin(req)) return { res: NextResponse.json({ error: '請求格式不對' }, { status: 403 }) };
  initDB();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return { res: NextResponse.json({ error: '找不到這張圖卡' }, { status: 404 }) };
  return { owner: session.sub, id };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const o = await owned(req, params, false);
  if (!o.owner) return o.res!;
  const card = getCard(o.owner, o.id!);
  return card ? NextResponse.json({ card }) : NextResponse.json({ error: '找不到這張圖卡' }, { status: 404 });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const o = await owned(req, params, true);
  if (!o.owner) return o.res!;
  const body = await req.json().catch(() => null) as { data?: unknown } | null;
  const r = saveCard(o.owner, o.id!, body?.data);
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: 400 }) : NextResponse.json({ success: true });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const o = await owned(req, params, true);
  if (!o.owner) return o.res!;
  const r = startAiWrite(o.owner, o.id!);
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: 404 }) : NextResponse.json({ success: true });
}
