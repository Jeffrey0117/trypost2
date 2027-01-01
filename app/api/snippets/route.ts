import { NextRequest, NextResponse } from 'next/server';
import { guardOwner, sendResult } from '@/lib/api-guard';
import { addSnippet, listSnippets, markCopied, removeSnippet, updateSnippet } from '@/lib/snippets';

// 海巡: GET the list, POST { accountId, topic, text }, PATCH { id, topic, text } or { id, copied: true }, DELETE ?id=

export async function GET(req: NextRequest) {
  const g = guardOwner(req, false);
  return 'res' in g ? g.res : NextResponse.json({ snippets: listSnippets(g.owner) });
}

export async function POST(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  const body = await req.json().catch(() => null) as { accountId?: unknown; topic?: unknown; text?: unknown } | null;
  return sendResult(addSnippet(g.owner, Number(body?.accountId), body?.topic, body?.text));
}

export async function PATCH(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  const body = await req.json().catch(() => null) as { id?: unknown; topic?: unknown; text?: unknown; copied?: unknown } | null;
  const id = Number(body?.id);
  if (body?.copied === true) return sendResult(markCopied(g.owner, id) ? { ok: true } : { error: '找不到這句' });
  return sendResult(updateSnippet(g.owner, id, body?.topic, body?.text));
}

export async function DELETE(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  if (!removeSnippet(g.owner, Number(req.nextUrl.searchParams.get('id')))) return NextResponse.json({ error: '找不到這句' }, { status: 404 });
  return NextResponse.json({ success: true });
}
