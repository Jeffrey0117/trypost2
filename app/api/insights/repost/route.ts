import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { repostPublishedPost } from '@/lib/manual-posts';

/** POST { id } — 轉發 one of your own Threads posts again (成效 → 表現最好的). */
export async function POST(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const body = await req.json().catch(() => null) as { id?: unknown } | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '貼文編號不對' }, { status: 400 });
  const done = await repostPublishedPost(session.sub, id);
  return 'error' in done ? NextResponse.json({ error: done.error }, { status: 409 }) : NextResponse.json({ success: true });
}
