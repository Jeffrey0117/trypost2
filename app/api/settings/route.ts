import { NextRequest, NextResponse } from 'next/server';
import { initDB, getSetting } from '@/lib/db';
import { requireAuth, requireSameOrigin } from '@/lib/auth';
import { ensureSchedulerRunning, toggleKillSwitch } from '@/lib/scheduler';

// The sidebar's 急停 button: read its state, flip it.

export async function GET(req: NextRequest) {
  const session = requireAuth(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  initDB();
  ensureSchedulerRunning();
  return NextResponse.json({ settings: { kill_switch: getSetting('kill_switch') ?? 'false' } });
}

export async function POST(req: NextRequest) {
  const session = requireAuth(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const body = await req.json().catch(() => null) as { action?: string } | null;
  if (body?.action === 'scheduler_toggle') return NextResponse.json({ kill_switch: toggleKillSwitch() });
  return NextResponse.json({ error: '不支援這個設定' }, { status: 400 });
}
