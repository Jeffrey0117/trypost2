import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { saveImage } from '@/lib/media';
import { MAX_VIDEO_BYTES, saveVideo } from '@/lib/video';

/** Multipart upload, field "file" (JPG/PNG image or MP4/MOV video). Returns { name } to attach to a post. */
export async function POST(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > MAX_VIDEO_BYTES + 64 * 1024) return NextResponse.json({ error: '檔案最大 95MB' }, { status: 413 });
  initDB();
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string') return NextResponse.json({ error: '沒收到檔案' }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const isVideo = file.type.startsWith('video/') || bytes.subarray(4, 8).toString('latin1') === 'ftyp';
  const result = isVideo ? await saveVideo(session.sub, bytes) : await saveImage(session.sub, bytes);
  if ('error' in result) return NextResponse.json(result, { status: 400 });
  return NextResponse.json(result);
}
