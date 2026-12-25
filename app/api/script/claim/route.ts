import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { profileOfToken } from '@/lib/script-profiles';
import { claimJob, countWaiting, scriptPaused } from '@/lib/script-jobs';
import { isScriptPlatform } from '@/lib/script-platforms';

/** The browser script asks for work. Header X-Script-Token = the profile's 連線碼. Body { platform, peek? }; peek only counts. */
export async function POST(req: NextRequest) {
  initDB();
  const profile = profileOfToken(req.headers.get('x-script-token') || '');
  if (!profile) return NextResponse.json({ error: '連線碼不對或已撤銷，到 PooPi 的「帳號管理」重新產生' }, { status: 401 });
  const body = await req.json().catch(() => null) as { platform?: unknown; peek?: unknown } | null;
  if (!isScriptPlatform(body?.platform)) return NextResponse.json({ error: '不認得這個平台' }, { status: 400 });
  const job = body.peek === true ? null : claimJob(profile.id, body.platform);
  return NextResponse.json({ job, waiting: countWaiting(profile.id, body.platform), paused: scriptPaused() });
}
