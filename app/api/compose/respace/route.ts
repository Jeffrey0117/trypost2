import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { respaceScheduledPosts } from '@/lib/manual-posts';
import { MAX_GAP, MIN_GAP } from '@/lib/slot-times';

// POST { accountId, gapMinutes, quietStart, quietEnd } — 排程中「每隔 N 重排」: the account switches to 每隔 N
// (skipping the quiet hours) and its waiting posts are laid out again in order.
const minuteOk = (n: number) => Number.isInteger(n) && n >= 0 && n < 1440;

export async function POST(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const body = await req.json().catch(() => null) as { accountId?: unknown; gapMinutes?: unknown; quietStart?: unknown; quietEnd?: unknown } | null;
  const accountId = Number(body?.accountId);
  const gap = Number(body?.gapMinutes);
  const quietStart = Number(body?.quietStart);
  const quietEnd = Number(body?.quietEnd);
  if (!Number.isInteger(accountId) || accountId <= 0) return NextResponse.json({ error: '帳號不對' }, { status: 400 });
  if (!Number.isInteger(gap) || gap < MIN_GAP || gap > MAX_GAP) return NextResponse.json({ error: '間隔要在 10 分鐘到 24 小時之間' }, { status: 400 });
  if (!minuteOk(quietStart) || !minuteOk(quietEnd)) return NextResponse.json({ error: '不發時段的時間不對' }, { status: 400 });
  const moved = respaceScheduledPosts(session.sub, accountId, gap, quietStart, quietEnd);
  return NextResponse.json({ success: true, moved });
}
