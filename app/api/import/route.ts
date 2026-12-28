import { NextRequest, NextResponse } from 'next/server';
import { isScriptPlatform } from '@/lib/script-platforms';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { listAccounts } from '@/lib/accounts';
import { saveImage, validateOwnedMedia } from '@/lib/media';
import { getDb, initDB } from '@/lib/db';
import { createScheduledPost, validatePostInput } from '@/lib/manual-posts';
import { isVideoName } from '@/lib/video';
import { openPack, packFrom, type PackFiles } from '@/lib/post-pack';
import { detectFormat, parseLibraryMd, parsePlainMd } from '@/lib/library-parse';
import { findDuplicates, MAX_ITEMS_PER_IMPORT, textKey } from '@/lib/library';
import { similarToNew } from '@/lib/library-similar';

// 匯入貼文包 (lib/post-pack.ts): POST the .zip → its posts with the pictures already uploaded, to look over;
// (kind 'timed'). Posts without times (kind 'library') come back the same way and are saved by POST /api/library.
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

  let files: PackFiles;
  try {
    files = openPack(Buffer.from(await file.arrayBuffer()), file.name);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : '讀不懂這個檔案' }, { status: 400 });
  }
  return detectFormat(files.md) === 'timed' ? timedPreview(session.sub, files) : libraryPreview(session.sub, files);
}

/** Each picture uploaded once, even if two posts use it. full name → stored name, or why it was refused. */
async function uploadAll(ownerId: string, images: Map<string, Buffer>) {
  const saved = new Map<string, string>();
  const refused = new Map<string, string>();
  for (const [name, bytes] of images) {
    const result = await saveImage(ownerId, bytes);
    if ('error' in result) refused.set(name, result.error);
    else saved.set(name, result.name);
  }
  return { saved, refused };
}

async function timedPreview(ownerId: string, files: PackFiles) {
  const { pack, images } = packFrom(files);
  if (pack.posts.length > MAX_POSTS) return NextResponse.json({ error: `一次最多 ${MAX_POSTS} 篇` }, { status: 400 });
  const { saved, refused } = await uploadAll(ownerId, images);
  const problems = [...pack.problems, ...[...refused].map(([name, why]) => `${name}：${why}`)];
  const posts = pack.posts.map(p => ({ at: p.at, text: p.text, media: p.images.map(i => saved.get(i)).filter((n): n is string => !!n) }));
  return NextResponse.json({ kind: 'timed', account: pack.account, platform: pack.platform, posts, problems });
}

async function libraryPreview(ownerId: string, files: PackFiles) {
  const drafts = detectFormat(files.md) === 'library' ? parseLibraryMd(files.md) : parsePlainMd(files.md);
  if (!drafts.length) return NextResponse.json({ error: '檔案裡沒有文章' }, { status: 400 });
  if (drafts.length > MAX_ITEMS_PER_IMPORT) return NextResponse.json({ error: `一次最多 ${MAX_ITEMS_PER_IMPORT} 篇，這個檔有 ${drafts.length} 篇` }, { status: 400 });
  const images = new Map<string, Buffer>();
  for (const name of drafts.flatMap(d => d.images).map(files.find)) if (name) images.set(name, files.bytes(name));
  const { saved } = await uploadAll(ownerId, images);
  const known = findDuplicates(ownerId, drafts.map(d => d.text));
  const similar = similarToNew(ownerId, drafts.map(d => d.text), n => `這個檔的第 ${n + 1} 篇`);
  const seen = new Map<string, number>();
  const items = drafts.map(({ images: wanted, ...d }, n) => {
    const stored = wanted.map(w => ({ w, name: saved.get(files.find(w) ?? '') }));
    const key = textKey(d.text);
    const earlier = seen.get(key);
    if (earlier === undefined) seen.set(key, n);
    const duplicate = !d.text ? '' : earlier !== undefined ? `這個檔的第 ${earlier + 1} 篇` : known.get(key) ?? '';
    return { ...d, media: stored.flatMap(s => s.name ?? []), missing: stored.filter(s => !s.name).map(s => s.w).join('、'), duplicate, similar: duplicate ? '' : similar[n] };
  });
  return NextResponse.json({ kind: 'library', items });
}

export async function PUT(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const body = await req.json().catch(() => null) as { accountId?: unknown; posts?: unknown } | null;
  const account = listAccounts(session.sub).find(a => a.id === Number(body?.accountId));
  if (!account) return NextResponse.json({ error: '請選一個帳號' }, { status: 400 });
  if (isScriptPlatform(account.platform)) return NextResponse.json({ error: 'Dcard 每篇要有標題和看板，不能用匯入' }, { status: 400 });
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
