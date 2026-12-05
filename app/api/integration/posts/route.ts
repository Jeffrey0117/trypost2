import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { integrationOwner } from '@/lib/integration';
import { listAccounts } from '@/lib/accounts';
import { saveImage, validateOwnedMedia } from '@/lib/media';
import { isVideoName, saveVideo, videoDuration } from '@/lib/video';
import { createScheduledPost, publishDuePosts, validatePostInput } from '@/lib/manual-posts';

/**
 * Post now, on behalf of the owner's own tool.
 * Multipart: file (one video, or 1..10 images, repeated "file" fields; none = text-only Threads post), caption, account (username), platform (instagram|threads, default instagram).
 * Returns { id } at once; publishing runs in the background — poll GET /api/integration/posts/{id}.
 */
export async function POST(req: NextRequest) {
  const owner = integrationOwner(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  initDB();
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: '要用 multipart 上傳' }, { status: 400 });

  const platform = form.get('platform') === 'threads' ? 'threads' : 'instagram';
  const username = String(form.get('account') || '').replace(/^@/, '').trim().toLowerCase();
  const account = listAccounts(owner).find(a => a.platform === platform && a.username.toLowerCase() === username);
  if (!account) return NextResponse.json({ error: `trypost2 沒有連 ${platform} @${username}` }, { status: 404 });

  // No file is fine for a text-only Threads post; Instagram's own rule (needs media) is checked below.
  const files = form.getAll('file').filter((f): f is File => typeof f !== 'string');
  const names: string[] = [];
  for (const file of files) {
    const bytes = Buffer.from(await file.arrayBuffer());
    const isVideo = file.type.startsWith('video/') || bytes.subarray(4, 8).toString('latin1') === 'ftyp';
    const saved = isVideo ? await saveVideo(owner, bytes) : await saveImage(owner, bytes);
    if ('error' in saved) return NextResponse.json({ error: `${file.name}: ${saved.error}` }, { status: 400 });
    names.push(saved.name);
  }
  const media = validateOwnedMedia(owner, names);
  if (!media) return NextResponse.json({ error: '影片要單獨一篇，或最多 20 張圖' }, { status: 400 });

  const caption = String(form.get('caption') || '');
  const input = validatePostInput({
    accountId: account.id, text: caption, scheduledAt: null, platform, mediaCount: media.length,
    videoSeconds: media.length === 1 && isVideoName(media[0]) ? videoDuration(media[0]) : 0,
  });
  if ('error' in input) return NextResponse.json({ error: input.error }, { status: 400 });

  const id = createScheduledPost(owner, account.id, input.text, Date.now(), media);
  void publishDuePosts(id).catch(() => undefined);
  return NextResponse.json({ id });
}
