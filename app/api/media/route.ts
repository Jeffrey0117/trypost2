import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { MAX_IMAGE_BYTES, saveImage } from '@/lib/media';

/** Multipart upload, field "file". Returns { name } to attach to a post. */
export async function POST(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > MAX_IMAGE_BYTES + 64 * 1024) return NextResponse.json({ error: '圖片最大 8MB' }, { status: 413 });
  initDB();
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string') return NextResponse.json({ error: '沒收到圖片' }, { status: 400 });
  const result = await saveImage(session.sub, Buffer.from(await file.arrayBuffer()));
  if ('error' in result) return NextResponse.json(result, { status: 400 });
  return NextResponse.json(result);
}
