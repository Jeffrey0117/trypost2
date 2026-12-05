import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { crossPost, getOwnedPosts, publishDuePosts } from '@/lib/manual-posts';

/** Body { id } — post the same text and media now to the same-name account on the other platform. */
export async function POST(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const body = await req.json().catch(() => null) as { id?: unknown } | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '貼文編號不對' }, { status: 400 });
  const made = crossPost(session.sub, id);
  if ('error' in made) return NextResponse.json(made, { status: 400 });
  void publishDuePosts(made.id).catch(() => undefined);
  return NextResponse.json({ ...made, post: getOwnedPosts(session.sub, [made.id])[0] });
}
