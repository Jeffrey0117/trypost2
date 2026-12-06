import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { crossPost, getOwnedPosts, publishDuePosts } from '@/lib/manual-posts';
import { validateOwnedMedia } from '@/lib/media';
import { mediaShapeError } from '@/lib/post-media';

/** Body { id, media? } — media = pictures/video added in the dialog (e.g. a text-only Threads post going to IG); post the same text and media now to the same-name account on the other platform. */
export async function POST(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const body = await req.json().catch(() => null) as { id?: unknown; media?: unknown; text?: unknown } | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '貼文編號不對' }, { status: 400 });
  const media = validateOwnedMedia(session.sub, body?.media);
  if (!media) return NextResponse.json({ error: '圖片不對，請重新上傳' }, { status: 400 });
  const shape = mediaShapeError(media);
  if (shape) return NextResponse.json({ error: shape }, { status: 400 });
  const made = crossPost(session.sub, id, media, typeof body?.text === 'string' ? body.text : undefined);
  if ('error' in made) return NextResponse.json(made, { status: 400 });
  void publishDuePosts(made.id).catch(() => undefined);
  return NextResponse.json({ ...made, post: getOwnedPosts(session.sub, [made.id])[0] });
}
