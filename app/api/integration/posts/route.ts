import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { integrationOwner } from '@/lib/integration';
import { listAccounts } from '@/lib/accounts';
import { publicMediaUrl, saveImage, validateOwnedMedia } from '@/lib/media';
import { isVideoName, saveVideo, videoDuration } from '@/lib/video';
import { createScheduledPost, getOwnedPosts, listPostsInRange, publishDuePosts, validatePostInput } from '@/lib/manual-posts';
import { nextQueueSlot, nextSlotForAccount } from '@/lib/slots';
import { validateReplies } from '@/lib/post-replies';

/**
 * Hand a post over from the owner's own tool (AutoReel, 拍吧).
 * Multipart fields:
 *   file      one video, or 1..20 images (repeat the field); none = text-only Threads post
 *   caption, account (username), platform (instagram | threads | youtube, default instagram; youtube = one video, caption's first line is the title)
 *   when      "now" (default) | "next" (next free daily slot for that account) | epoch ms
 *   slots     with when=next: the account's daily times, e.g. "12:00,20:00" (Taipei)
 *   reply     Threads only, optional, repeatable: follow-up replies posted under it in order (串文)
 * Returns { id, scheduledAt } at once; "now" publishes in the background — poll GET /api/integration/posts?ids=…
 */
export async function POST(req: NextRequest) {
  const owner = integrationOwner(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  initDB();
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: '要用 multipart 上傳' }, { status: 400 });

  const asked = form.get('platform');
  const platform = asked === 'threads' || asked === 'youtube' ? asked : 'instagram';
  const username = String(form.get('account') || '').replace(/^@/, '').trim().toLowerCase();
  const account = listAccounts(owner).find(a => a.platform === platform && a.username.toLowerCase() === username);
  if (!account) return NextResponse.json({ error: `trypost2 沒有連 ${platform} @${username}` }, { status: 404 });

  const when = String(form.get('when') || form.get('scheduledAt') || 'now');
  // "next" without its own slots joins the account's queue (re-flowed when its 發文時段 change); with slots it is a fixed time.
  const queued = when === 'next' && !form.get('slots');
  const scheduledAt = when === 'now' ? null : queued ? nextQueueSlot(account.id) : when === 'next' ? nextSlotForAccount(account.id, form.get('slots')) : Number(when);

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

  const input = validatePostInput({
    accountId: account.id, text: String(form.get('caption') || ''), scheduledAt, platform, mediaCount: media.length,
    videoSeconds: media.length === 1 && isVideoName(media[0]) ? videoDuration(media[0]) : 0,
  });
  if ('error' in input) return NextResponse.json({ error: input.error }, { status: 400 });

  const replies = validateReplies(form.getAll('reply').map(String));
  if ('error' in replies) return NextResponse.json({ error: replies.error }, { status: 400 });
  if (replies.length && platform !== 'threads') return NextResponse.json({ error: '接的留言只有 Threads 能發' }, { status: 400 });

  const at = input.scheduledAt ?? Date.now();
  const id = createScheduledPost(owner, account.id, input.text, at, media, 'post', queued, replies);
  if (input.scheduledAt === null) void publishDuePosts(id).catch(() => undefined);
  return NextResponse.json({ id, scheduledAt: at });
}

/**
 * ?ids=1,2,3 → [{ id, status, url, error, scheduledAt }] (status: scheduled | publishing | posted | failed | unknown | cancelled)
 * ?from=ms&to=ms → calendar: every post in that window with account, text and public media URLs
 */
export async function GET(req: NextRequest) {
  const owner = integrationOwner(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  initDB();
  const from = Number(req.nextUrl.searchParams.get('from'));
  const to = Number(req.nextUrl.searchParams.get('to'));
  if (Number.isFinite(from) && Number.isFinite(to) && to > from && to - from <= 100 * 86400_000) {
    const avatars = new Map(listAccounts(owner).map(a => [a.id, a.avatar_url]));
    const posts = listPostsInRange(owner, from, to).map(p => ({
      id: p.id, platform: p.platform, account: p.username, avatar: avatars.get(p.account_id) || '',
      text: p.text, media: p.media.map(publicMediaUrl), status: p.status, scheduledAt: p.scheduled_at, postedAt: p.posted_at, url: p.threads_url, error: p.error,
    }));
    return NextResponse.json({ posts });
  }
  const ids = (req.nextUrl.searchParams.get('ids') || '').split(',').map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 200);
  const posts = getOwnedPosts(owner, ids).map(p => ({ id: p.id, status: p.status, url: p.threads_url, error: p.error, scheduledAt: p.scheduled_at }));
  return NextResponse.json({ posts });
}
