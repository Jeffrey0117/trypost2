import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { hasSubscription, notifyOwner, parseSubscription, pushPublicKey, removeSubscription, saveSubscription } from '@/lib/push';

/** ?endpoint=… → whether this browser is subscribed; always returns the public key to subscribe with. */
export async function GET(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  initDB();
  const endpoint = req.nextUrl.searchParams.get('endpoint');
  return NextResponse.json({ publicKey: pushPublicKey(), subscribed: endpoint ? hasSubscription(session.sub, endpoint) : false });
}

/** Body: { subscription } — turn on for this browser, and send a test notification. */
export async function POST(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const body = await req.json().catch(() => null) as { subscription?: unknown } | null;
  const sub = parseSubscription(body?.subscription);
  if (!sub) return NextResponse.json({ error: '通知資料不對' }, { status: 400 });
  saveSubscription(session.sub, sub);
  await notifyOwner(session.sub, { title: '通知開好了', body: '發文失敗、自動回覆要重新授權時會通知你。' });
  return NextResponse.json({ success: true });
}

/** Body: { endpoint } — turn off for this browser. */
export async function DELETE(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const body = await req.json().catch(() => null) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint === 'string') removeSubscription(session.sub, body.endpoint);
  return NextResponse.json({ success: true });
}
