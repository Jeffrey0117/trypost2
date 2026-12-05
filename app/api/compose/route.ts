import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser, type Session } from '@/lib/auth';
import { listAccounts } from '@/lib/accounts';
import { cancelScheduledPost, createScheduledPost, getOwnedPosts, listScheduledPosts, ownedPostInfo, publishDuePosts, updateScheduledPost, validatePostInput } from '@/lib/manual-posts';
import { validateOwnedMedia } from '@/lib/media';
import { isVideoName, videoDuration } from '@/lib/video';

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

/** Body: { accountIds: number[], text, media?: string[] (uploaded names), scheduledAt: epoch ms | null (null = post now) } */
export async function POST(req: NextRequest) {
  const session = guard(req, true);
  if (session instanceof NextResponse) return session;
  const body = await req.json().catch(() => null) as { accountIds?: unknown; text?: unknown; media?: unknown; scheduledAt?: unknown } | null;
  const media = validateOwnedMedia(session.sub, body?.media);
  if (!media) return NextResponse.json({ error: '圖片不對，請重新上傳' }, { status: 400 });
  const accountIds = Array.isArray(body?.accountIds) ? body.accountIds : [];
  if (accountIds.length === 0 || accountIds.length > 20) return NextResponse.json({ error: '至少選一個帳號' }, { status: 400 });

  const platformOf = new Map(listAccounts(session.sub).map(account => [account.id, account.platform]));
  const inputs = [];
  for (const accountId of accountIds) {
    const platform = platformOf.get(Number(accountId));
    if (!platform) return NextResponse.json({ error: '找不到這個帳號' }, { status: 400 });
    const input = validatePostInput({ accountId, text: body?.text, scheduledAt: body?.scheduledAt, platform, mediaCount: media.length, videoSeconds: media.length === 1 && isVideoName(media[0]) ? videoDuration(media[0]) : 0 });
    if ('error' in input) return NextResponse.json({ error: input.error }, { status: 400 });
    inputs.push(input);
  }
  const created: number[] = [];
  for (const input of inputs) {
    try {
      created.push(createScheduledPost(session.sub, input.accountId, input.text, input.scheduledAt ?? Date.now(), media));
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : '建立失敗' }, { status: 400 });
    }
  }
  if (inputs[0].scheduledAt === null) {
    publishInBackground(created);
  }
  return NextResponse.json({ success: true, posts: getOwnedPosts(session.sub, created) });
}

/** Body: { id, text, scheduledAt } — edit, reschedule or retry a post that has not gone out. */
export async function PATCH(req: NextRequest) {
  const session = guard(req, true);
  if (session instanceof NextResponse) return session;
  const body = await req.json().catch(() => null) as { id?: unknown; text?: unknown; scheduledAt?: unknown } | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '貼文編號不對' }, { status: 400 });
  const info = ownedPostInfo(session.sub, id);
  if (!info) return NextResponse.json({ error: '這篇已經發出或不存在' }, { status: 409 });
  const input = validatePostInput({ accountId: 1, text: body?.text, scheduledAt: body?.scheduledAt, ...info });
  if ('error' in input) return NextResponse.json({ error: input.error }, { status: 400 });
  if (!updateScheduledPost(session.sub, id, input.text, input.scheduledAt ?? Date.now())) return NextResponse.json({ error: '這篇已經發出或不存在' }, { status: 409 });
  if (input.scheduledAt === null) publishInBackground([id]);
  return NextResponse.json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const session = guard(req, true);
  if (session instanceof NextResponse) return session;
  const id = Number(req.nextUrl.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '貼文編號不對' }, { status: 400 });
  if (!cancelScheduledPost(session.sub, id)) return NextResponse.json({ error: '這篇已經發出或不存在' }, { status: 409 });
  return NextResponse.json({ success: true });
}
