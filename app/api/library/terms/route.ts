import { NextRequest } from 'next/server';
import { guardOwner, sendResult } from '@/lib/api-guard';
import { addTerm, removeTerm, updateTerm } from '@/lib/library-terms';

// 主題 / 策略 / 系列. The lists themselves come with GET /api/library.
type Body = { id?: unknown; kind?: unknown; name?: unknown; note?: unknown } | null;

export async function POST(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  const body = await req.json().catch(() => null) as Body;
  return sendResult(addTerm(g.owner, body?.kind, body?.name, body?.note));
}

export async function PATCH(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  const body = await req.json().catch(() => null) as Body;
  return sendResult(updateTerm(g.owner, Number(body?.id), { name: body?.name, note: body?.note }));
}

export async function DELETE(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  return sendResult(removeTerm(g.owner, Number(req.nextUrl.searchParams.get('id'))));
}
