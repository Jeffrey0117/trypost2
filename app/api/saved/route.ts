import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { listSaved, removeSaved, savePost, updateSaved } from '@/lib/saved-posts';

// 收藏: GET the list, POST { url } to keep a post, PATCH { id, note?, reply? }, DELETE ?id=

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
  return NextResponse.json({ saved: listSaved(g.owner) });
}

export async function POST(req: NextRequest) {
  const g = guard(req, true);
  if (!g.owner) return g.res!;
  const body = await req.json().catch(() => null) as { url?: unknown } | null;
  const r = await savePost(g.owner, typeof body?.url === 'string' ? body.url.slice(0, 2000) : '');
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: 400 }) : NextResponse.json({ saved: r.ok });
}

export async function PATCH(req: NextRequest) {
  const g = guard(req, true);
  if (!g.owner) return g.res!;
  const body = await req.json().catch(() => null) as { id?: unknown; note?: unknown; reply?: unknown } | null;
  const r = updateSaved(g.owner, Number(body?.id), { note: body?.note, reply: body?.reply });
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: 400 }) : NextResponse.json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const g = guard(req, true);
  if (!g.owner) return g.res!;
  if (!removeSaved(g.owner, Number(req.nextUrl.searchParams.get('id')))) return NextResponse.json({ error: '找不到這篇收藏' }, { status: 404 });
  return NextResponse.json({ success: true });
}
