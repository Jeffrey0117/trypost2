import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { RESPACE_MAX_GAP, RESPACE_MIN_GAP, respaceScheduledPosts } from '@/lib/manual-posts';

// POST { accountId, gapMinutes } — 排程中「每隔 N」: re-lay this account's scheduled posts in order, N minutes apart.
export async function POST(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const body = await req.json().catch(() => null) as { accountId?: unknown; gapMinutes?: unknown } | null;
  const accountId = Number(body?.accountId);
  const gap = Number(body?.gapMinutes);
  if (!Number.isInteger(accountId) || accountId <= 0) return NextResponse.json({ error: '帳號不對' }, { status: 400 });
  if (!Number.isInteger(gap) || gap < RESPACE_MIN_GAP || gap > RESPACE_MAX_GAP) return NextResponse.json({ error: '間隔要在 10 分鐘到 24 小時之間' }, { status: 400 });
  const moved = respaceScheduledPosts(session.sub, accountId, gap);
  return NextResponse.json({ success: true, moved });
}
