import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser, type Session } from '@/lib/auth';
import { listAccounts } from '@/lib/accounts';
import { cancelScheduledPost, createScheduledPost, deletePublishedPost, getOwnedPosts, listScheduledPosts, ownedPostInfo, publishDuePosts, updateScheduledPost, validatePostInput } from '@/lib/manual-posts';
import { validateOwnedMedia } from '@/lib/media';
import { videoDuration } from '@/lib/video';
import { nextQueueSlot } from '@/lib/slots';
import { parseRuleInput, saveRule } from '@/lib/auto-reply-store';
import { splitMedia, mediaShapeError, type PostKind } from '@/lib/post-media';
import { validateReplies } from '@/lib/post-replies';
import { isScriptPlatform, parsePostExtras } from '@/lib/script-platforms';

function guard(req: NextRequest, write: boolean): Session | NextResponse {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (write && !requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  return session;
}

/** Images can take Meta 10s+ to process; answer right away and let the page watch the status. */
function publishInBackground(ids: number[]): void {
  void (async () => {
    for (const id of ids) await publishDuePosts(id).catch(() => undefined);
  })();
}

export async function GET(req: NextRequest) {
  const session = guard(req, false);
  if (session instanceof NextResponse) return session;
  return NextResponse.json({ posts: listScheduledPosts(session.sub), accounts: listAccounts(session.sub) });
}

/** Body: { accountIds: number[], text, media?: string[] (uploaded names; a video + one image = video with cover), scheduledAt: epoch ms | null (null = post now) | 'queue' (each account's next free daily slot, behind what is already queued), story?: true (IG accounts post it as a 限時動態), thread?: string[] (串文: own follow-up comments, Threads accounts only), title, board (Dcard accounts only) } */
export async function POST(req: NextRequest) {
  const session = guard(req, true);
  if (session instanceof NextResponse) return session;
  const body = await req.json().catch(() => null) as { accountIds?: unknown; text?: unknown; media?: unknown; scheduledAt?: unknown; story?: unknown; thread?: unknown; title?: unknown; board?: unknown; autoReply?: { keywords?: unknown; reply?: unknown; replies?: unknown; dm?: unknown } } | null;
  const media = validateOwnedMedia(session.sub, body?.media);
  if (!media) return NextResponse.json({ error: '圖片不對，請重新上傳' }, { status: 400 });
  const shape = mediaShapeError(media);
  if (shape) return NextResponse.json({ error: shape }, { status: 400 });
  const { video } = splitMedia(media);
  const videoSeconds = video ? videoDuration(video) : 0;
  const thread = validateReplies(body?.thread);
  if ('error' in thread) return NextResponse.json({ error: thread.error }, { status: 400 });
  const accountIds = Array.isArray(body?.accountIds) ? body.accountIds : [];
  if (accountIds.length === 0 || accountIds.length > 20) return NextResponse.json({ error: '至少選一個帳號' }, { status: 400 });

  const platformOf = new Map(listAccounts(session.sub).map(account => [account.id, account.platform]));
  const inputs = [];
  for (const accountId of accountIds) {
    const platform = platformOf.get(Number(accountId));
    if (!platform) return NextResponse.json({ error: '找不到這個帳號' }, { status: 400 });
    const kind: PostKind = body?.story === true && platform === 'instagram' ? 'story' : 'post';
    // A video's cover image is not a second item; Threads/IG see "one video".
    const mediaCount = video ? 1 : media.length;
    const queued = body?.scheduledAt === 'queue';
    const scheduledAt = queued ? nextQueueSlot(Number(accountId)) : body?.scheduledAt;
    const input = validatePostInput({ accountId, text: body?.text, scheduledAt, platform, mediaCount: kind === 'story' ? media.length : mediaCount, videoSeconds, kind });
    if ('error' in input) return NextResponse.json({ error: input.error }, { status: 400 });
    const extras = isScriptPlatform(platform) ? parsePostExtras(body?.title, body?.board) : undefined;
    if (extras && 'error' in extras) return NextResponse.json({ error: extras.error }, { status: 400 });
    inputs.push({ ...input, kind, queued, extras });
  }
  // Optional: "this post — when someone comments (with a keyword), reply / DM". One rule per created post.
  const ar = body?.autoReply;
  const replyList = (Array.isArray(ar?.replies) ? ar.replies : [ar?.reply]).filter((r): r is string => typeof r === 'string').map(r => r.trim()).filter(Boolean);
  const replyText = replyList[0] ?? '';
  const dmText = typeof ar?.dm === 'string' ? ar.dm.trim() : '';
  if (ar && !replyText && !dmText) return NextResponse.json({ error: '自動回覆要填回覆或私訊其中一個' }, { status: 400 });
  if (ar && !replyText && inputs.some(i => platformOf.get(i.accountId) === 'threads')) return NextResponse.json({ error: 'Threads 只能公開回覆，自動回覆要填「回覆」' }, { status: 400 });
  const created: number[] = [];
  for (const input of inputs) {
    try {
      created.push(createScheduledPost(session.sub, input.accountId, input.text, input.scheduledAt ?? Date.now(), media, input.kind, input.queued,
        platformOf.get(input.accountId) === 'threads' ? thread : [], input.extras));
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : '建立失敗' }, { status: 400 });
    }
  }
  if (ar) {
    inputs.forEach((input, i) => {
      if (input.kind === 'story' || input.extras) return; // stories and 腳本發文 posts have no comments we can read
      const rule = parseRuleInput({ accountId: input.accountId, keywords: ar.keywords, replies: replyList, dmText });
      if (!('error' in rule)) saveRule(session.sub, { ...rule, postId: created[i] });
    });
  }
  if (inputs[0].scheduledAt === null) {
    publishInBackground(created);
  }
  return NextResponse.json({ success: true, posts: getOwnedPosts(session.sub, created) });
}

/** Body: { id, text, scheduledAt, thread? } — edit, reschedule or retry a post that has not gone out (thread omitted = keep). */
export async function PATCH(req: NextRequest) {
  const session = guard(req, true);
  if (session instanceof NextResponse) return session;
  const body = await req.json().catch(() => null) as { id?: unknown; text?: unknown; scheduledAt?: unknown; thread?: unknown; media?: unknown; title?: unknown; board?: unknown } | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '貼文編號不對' }, { status: 400 });
  const info = ownedPostInfo(session.sub, id);
  if (!info) return NextResponse.json({ error: '這篇已經發出或不存在' }, { status: 409 });
  // media given = the pictures/video were edited too (same rules as a new post); left out = unchanged.
  let media: string[] | undefined;
  let videoSeconds: number | undefined;
  if (body?.media !== undefined) {
    const owned = validateOwnedMedia(session.sub, body.media);
    if (!owned) return NextResponse.json({ error: '圖片不對，請重新上傳' }, { status: 400 });
    const shape = mediaShapeError(owned);
    if (shape) return NextResponse.json({ error: shape }, { status: 400 });
    const { video } = splitMedia(owned);
    media = owned;
    videoSeconds = video ? videoDuration(video) : 0;
  }
  const input = validatePostInput({ accountId: 1, text: body?.text, scheduledAt: body?.scheduledAt, ...info, ...(media ? { mediaCount: media.length, videoSeconds } : {}) });
  if ('error' in input) return NextResponse.json({ error: input.error }, { status: 400 });
  const thread = body?.thread === undefined ? undefined : validateReplies(body.thread);
  if (thread && 'error' in thread) return NextResponse.json({ error: thread.error }, { status: 400 });
  // left out (重新發, 現在發) = keep what the post has
  const extras = isScriptPlatform(info.platform) && (body?.title !== undefined || body?.board !== undefined) ? parsePostExtras(body.title, body.board) : undefined;
  if (extras && 'error' in extras) return NextResponse.json({ error: extras.error }, { status: 400 });
  if (!updateScheduledPost(session.sub, id, input.text, input.scheduledAt ?? Date.now(), info.platform === 'threads' ? thread : undefined, media, extras)) return NextResponse.json({ error: '這篇已經發出或不存在' }, { status: 409 });
  if (input.scheduledAt === null) publishInBackground([id]);
  return NextResponse.json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const session = guard(req, true);
  if (session instanceof NextResponse) return session;
  const id = Number(req.nextUrl.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '貼文編號不對' }, { status: 400 });
  if (cancelScheduledPost(session.sub, id)) return NextResponse.json({ success: true });
  // already out: delete it on Threads too
  const removed = await deletePublishedPost(session.sub, id);
  if ('error' in removed) return NextResponse.json({ error: removed.error }, { status: 409 });
  return NextResponse.json({ success: true });
}
