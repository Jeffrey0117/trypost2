import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { profileOfToken } from '@/lib/script-profiles';
import { reportJob } from '@/lib/script-jobs';

/** The browser script says how a claimed post is going. Body { postId, claim, stage, url?, reason? } (lib/script-jobs.ts). */
export async function POST(req: NextRequest) {
  initDB();
  const profile = profileOfToken(req.headers.get('x-script-token') || '');
  if (!profile) return NextResponse.json({ error: '連線碼不對或已撤銷，到 PooPi 的「帳號管理」重新產生' }, { status: 401 });
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const result = reportJob(profile.id, body ?? {});
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 409 });
  return NextResponse.json(result.ok);
}
