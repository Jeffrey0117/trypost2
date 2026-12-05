import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { integrationOwner } from '@/lib/integration';
import { getOwnedPosts } from '@/lib/manual-posts';

/** Status of a post handed over by the owner's tool: scheduled | publishing | posted | failed | unknown, plus url / error. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const owner = integrationOwner(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  initDB();
  const id = Number((await params).id);
  const post = Number.isInteger(id) ? getOwnedPosts(owner, [id])[0] : undefined;
  if (!post) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return NextResponse.json({ id: post.id, status: post.status, url: post.threads_url, error: post.error });
}
