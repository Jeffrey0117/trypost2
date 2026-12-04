import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireAuth, requireSameOrigin } from '@/lib/auth';
import { rejectReplyCandidate } from '@/lib/reply-agent';

type Context = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, context: Context) {
  if (!requireAuth(req)) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const id = Number((await context.params).id);
  const body = await req.json().catch(() => ({})) as { reason?: unknown };
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '候選貼文 ID 不對' }, { status: 400 });
  const result = rejectReplyCandidate(id, typeof body.reason === 'string' ? body.reason : undefined);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 409 });
  return NextResponse.json(result);
}
