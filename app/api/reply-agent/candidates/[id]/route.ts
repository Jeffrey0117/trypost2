import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireAuth, requireSameOrigin } from '@/lib/auth';
import { editReplyCandidate } from '@/lib/reply-agent';

type Context = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, context: Context) {
  if (!requireAuth(req)) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const id = Number((await context.params).id);
  const body = await req.json() as { replyText?: unknown };
  if (!Number.isInteger(id) || id <= 0 || typeof body.replyText !== 'string') return NextResponse.json({ error: '候選貼文 ID 或回覆內容不對' }, { status: 400 });
  const result = editReplyCandidate(id, body.replyText);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 422 });
  return NextResponse.json(result);
}
