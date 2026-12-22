import { NextRequest, NextResponse } from 'next/server';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { listAccounts } from '@/lib/accounts';
import { saveImage, validateOwnedMedia } from '@/lib/media';
import { getDb, initDB } from '@/lib/db';
import { createScheduledPost, validatePostInput } from '@/lib/manual-posts';
import { isVideoName } from '@/lib/video';
import { readPack } from '@/lib/post-pack';

// 匯入貼文包 (lib/post-pack.ts): POST the .zip → its posts with the pictures already uploaded, to look over;
// PUT the (possibly re-dated) list with an account → all of them scheduled, or none if one is wrong.

const MAX_PACK_BYTES = 100 * 1024 * 1024;
const MAX_POSTS = 200;

export async function POST(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  if (Number(req.headers.get('content-length') || 0) > MAX_PACK_BYTES) return NextResponse.json({ error: '檔案最大 100MB' }, { status: 413 });
  initDB();
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string') return NextResponse.json({ error: '沒收到檔案' }, { status: 400 });
  if (file.size > MAX_PACK_BYTES) return NextResponse.json({ error: '檔案最大 100MB' }, { status: 413 });

  let read;
  try {
    read = readPack(Buffer.from(await file.arrayBuffer()), file.name);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : '讀不懂這個檔案' }, { status: 400 });
  }
  const { pack, images } = read;
  if (pack.posts.length > MAX_POSTS) return NextResponse.json({ error: `一次最多 ${MAX_POSTS} 篇` }, { status: 400 });

  // each picture uploaded once, even if two posts use it
  const saved = new Map<string, string>();
  const problems = [...pack.problems];
  for (const [name, bytes] of images) {
    const result = await saveImage(session.sub, bytes);
    if ('error' in result) problems.push(`${name}：${result.error}`);
    else saved.set(name, result.name);
  }
  const posts = pack.posts.map(p => ({ at: p.at, text: p.text, media: p.images.map(i => saved.get(i)).filter((n): n is string => !!n) }));
  return NextResponse.json({ account: pack.account, platform: pack.platform, posts, problems });
}

export async function PUT(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const body = await req.json().catch(() => null) as { accountId?: unknown; posts?: unknown } | null;
  const account = listAccounts(session.sub).find(a => a.id === Number(body?.accountId));
  if (!account) return NextResponse.json({ error: '請選一個帳號' }, { status: 400 });
  const list = Array.isArray(body?.posts) ? body.posts as { at?: unknown; text?: unknown; media?: unknown }[] : [];
  if (!list.length || list.length > MAX_POSTS) return NextResponse.json({ error: `要 1 到 ${MAX_POSTS} 篇` }, { status: 400 });

  // check every post first, so a bad one in the middle doesn't leave half a day scheduled
  const ready = [];
  for (const [i, post] of list.entries()) {
    const media = validateOwnedMedia(session.sub, post?.media);
    // a pack only carries pictures (the POST above saves images only)
    if (!media || media.some(isVideoName)) return NextResponse.json({ error: `第 ${i + 1} 篇的圖片不對，重新匯入看看` }, { status: 400 });
    const input = validatePostInput({ accountId: account.id, text: post?.text, scheduledAt: post?.at, platform: account.platform, mediaCount: media.length });
    if ('error' in input) return NextResponse.json({ error: `第 ${i + 1} 篇：${input.error}` }, { status: 400 });
    if (input.scheduledAt === null) return NextResponse.json({ error: `第 ${i + 1} 篇沒有時間` }, { status: 400 });
    ready.push({ text: input.text, at: input.scheduledAt, media });
  }
  // all or nothing, so a retry after an error never schedules the same post twice
  const db = getDb();
  db.exec('BEGIN');
  try {
    for (const r of ready) createScheduledPost(session.sub, account.id, r.text, r.at, r.media);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    return NextResponse.json({ error: error instanceof Error ? error.message : '排程失敗，再試一次' }, { status: 500 });
  }
  return NextResponse.json({ success: true, count: ready.length });
}
