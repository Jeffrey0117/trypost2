import { NextRequest, NextResponse } from 'next/server';
import { initDB } from './db';
import { requireSameOrigin, requireUser } from './auth';

/** The signed-in owner, or the refusal to send back. write: also refuse requests from other sites. */
export function guardOwner(req: NextRequest, write: boolean): { owner: string } | { res: NextResponse } {
  const session = requireUser(req);
  if (!session) return { res: NextResponse.json({ error: '請先登入' }, { status: 401 }) };
  if (write && !requireSameOrigin(req)) return { res: NextResponse.json({ error: '請求格式不對' }, { status: 403 }) };
  initDB();
  return { owner: session.sub };
}

/** { ok } → 200 with it spread out, { error } → 400. */
export function sendResult(result: { ok: unknown } | { error: string }): NextResponse {
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ success: true, ...(typeof result.ok === 'object' ? result.ok : { value: result.ok }) });
}
