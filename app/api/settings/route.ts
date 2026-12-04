import { NextRequest, NextResponse } from 'next/server';
import { initDB, setSetting, getAllSettings, getDb, logAudit } from '@/lib/db';
import { requireAuth, requireSameOrigin } from '@/lib/auth';
import { ALLOWED_SETTING_KEYS, SCHEDULE_KEYS, validateReplyScheduleWindow, validateScheduleWindow, validateSettingValue } from '@/lib/settings-validation';
import { getReplyTargets } from '@/lib/reply-targets';
import {
  ensureSchedulerRunning,
  getContentAgentStatus,
  getSchedulerStatus,
  refreshSchedule,
  startScheduler,
  stopScheduler,
  setContentAgentEnabled,
  toggleKillSwitch,
} from '@/lib/scheduler';

const ALLOWED_KEYS = ALLOWED_SETTING_KEYS;

export async function GET(req: NextRequest) {
  const session = requireAuth(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });

  initDB();
  ensureSchedulerRunning();
  const action = new URL(req.url).searchParams.get('action');

  if (action === 'scheduler_status') return NextResponse.json({ slots: getSchedulerStatus(), agent: getContentAgentStatus() });
  return NextResponse.json({ settings: getAllSettings() });
}

export async function POST(req: NextRequest) {
  const session = requireAuth(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });

  initDB();
  const body = await req.json();
  if (body.action === 'content_agent') return NextResponse.json(setContentAgentEnabled(body.enabled === true));
  if (body.action === 'scheduler_toggle') return NextResponse.json({ kill_switch: toggleKillSwitch() });
  if (body.action === 'scheduler_restart') {
    if (body.enabled === true) {
      startScheduler();
      return NextResponse.json({ running: true });
    }
    stopScheduler();
    return NextResponse.json({ running: false });
  }
  if (typeof body.key !== 'string' || !ALLOWED_KEYS.has(body.key)) {
    return NextResponse.json({ error: '不支援這個設定' }, { status: 400 });
  }
  if (body.key === 'reply_posting_mode' && body.value === 'auto' && body.confirmAuto !== true) {
    return NextResponse.json({ error: '自動模式要你明確確認才能開' }, { status: 409 });
  }
  if (body.key === 'reply_auto_mode_approved' && body.value === 'true' && body.confirmAuto !== true) {
    return NextResponse.json({ error: '沒有明確確認，不能核准自動模式' }, { status: 409 });
  }
  if (body.key === 'reply_agent_enabled' && body.value === 'true' && !getReplyTargets(getDb(), true).length) {
    return NextResponse.json({ error: '先加至少一個啟用、比重大於 0 的回覆目標' }, { status: 400 });
  }

  const value = validateSettingValue(body.key, body.value);
  if (value instanceof Error) return NextResponse.json({ error: value.message }, { status: 400 });

  const windowError = validateScheduleWindow(body.key, value, getAllSettings()) || validateReplyScheduleWindow(body.key, value, getAllSettings());
  if (windowError) return NextResponse.json({ error: windowError }, { status: 400 });

  setSetting(body.key, value);
  if (body.key === 'reply_posting_mode' && value !== 'auto') setSetting('reply_auto_mode_approved', 'false');
  logAudit('setting_changed', `${body.key}=${value}`);

  if (SCHEDULE_KEYS.has(body.key)) {
    ensureSchedulerRunning();
    refreshSchedule();
  } else if (body.key === 'posting_mode' && value === 'auto') {
    ensureSchedulerRunning();
  }

  return NextResponse.json({ success: true, value });
}

