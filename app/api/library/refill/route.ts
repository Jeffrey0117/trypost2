import { NextRequest, NextResponse } from 'next/server';
import { guardOwner, sendResult } from '@/lib/api-guard';
import { listRefill, setRefill } from '@/lib/library-refill';

// 自動補貨, per account.
export async function GET(req: NextRequest) {
  const g = guardOwner(req, false);
  if ('res' in g) return g.res;
  return NextResponse.json({ accounts: listRefill(g.owner) });
}

/** Body: { accountId, enabled?, perDay? } → { added } posts moved into the queue right away */
export async function PATCH(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  const body = await req.json().catch(() => null) as { accountId?: unknown; enabled?: unknown; perDay?: unknown } | null;
  return sendResult(setRefill(g.owner, Number(body?.accountId), { enabled: body?.enabled, perDay: body?.perDay }));
}
