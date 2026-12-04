import { NextRequest, NextResponse } from 'next/server';
import { getDb, initDB } from '@/lib/db';
import { requireAuth, requireSameOrigin } from '@/lib/auth';
import { listAccounts } from '@/lib/accounts';
import { cancelScheduledPost, createScheduledPost, listScheduledPosts, publishDuePosts, updateScheduledPost, validatePostInput } from '@/lib/manual-posts';

function guard(req: NextRequest, write: boolean): NextResponse | null {
  if (!requireAuth(req)) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (write && !requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  return null;
}

export async function GET(req: NextRequest) {
  const denied = guard(req, false);
  if (denied) return denied;
  return NextResponse.json({ posts: listScheduledPosts(), accounts: listAccounts() });
}

/** Body: { accountIds: number[], text, scheduledAt: epoch ms | null (null = post now) } */
export async function POST(req: NextRequest) {
  const denied = guard(req, true);
  if (denied) return denied;
  const body = await req.json().catch(() => null) as { accountIds?: unknown; text?: unknown; scheduledAt?: unknown } | null;
  const accountIds = Array.isArray(body?.accountIds) ? body.accountIds : [];
  if (accountIds.length === 0) return NextResponse.json({ error: '至少選一個帳號' }, { status: 400 });

  const created: number[] = [];
  for (const accountId of accountIds) {
    const input = validatePostInput({ accountId, text: body?.text, scheduledAt: body?.scheduledAt });
    if ('error' in input) return NextResponse.json({ error: input.error }, { status: 400 });
    try {
      created.push(createScheduledPost(input.accountId, input.text, input.scheduledAt ?? Date.now()));
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : '建立失敗' }, { status: 400 });
    }
  }

  if (body?.scheduledAt === null || body?.scheduledAt === undefined) {
    for (const id of created) await publishDuePosts(id);
  }
  const rows = getDb().prepare(`SELECT id, status, error, threads_url FROM scheduled_posts WHERE id IN (${created.map(() => '?').join(',')})`).all(...created);
  return NextResponse.json({ success: true, posts: rows });
}

/** Body: { id, text, scheduledAt } — edit or reschedule a post that has not gone out. */
export async function PATCH(req: NextRequest) {
  const denied = guard(req, true);
  if (denied) return denied;
  const body = await req.json().catch(() => null) as { id?: unknown; text?: unknown; scheduledAt?: unknown } | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '貼文編號不對' }, { status: 400 });
  const input = validatePostInput({ accountId: 1, text: body?.text, scheduledAt: body?.scheduledAt });
  if ('error' in input) return NextResponse.json({ error: input.error }, { status: 400 });
  if (!updateScheduledPost(id, input.text, input.scheduledAt ?? Date.now())) return NextResponse.json({ error: '這篇已經發出或不存在' }, { status: 409 });
  if (input.scheduledAt === null) await publishDuePosts(id);
  return NextResponse.json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const denied = guard(req, true);
  if (denied) return denied;
  const id = Number(req.nextUrl.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '貼文編號不對' }, { status: 400 });
  if (!cancelScheduledPost(id)) return NextResponse.json({ error: '這篇已經發出或不存在' }, { status: 409 });
  return NextResponse.json({ success: true });
}
