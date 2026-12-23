import { NextRequest, NextResponse } from 'next/server';
import { guardOwner, sendResult } from '@/lib/api-guard';
import { deleteItems, importItems, listItems, matchingIds, MAX_ITEMS_PER_IMPORT, recallItems, updateItems, type ItemPatch, type LibraryFilter } from '@/lib/library';
import { listTerms } from '@/lib/library-terms';

// 內容庫: GET a page of posts (+ the tag lists), POST an import, PATCH one or many, DELETE.

const MAX_BODY = 30 * 1024 * 1024;

function filterFrom(q: URLSearchParams): LibraryFilter {
  const get = (key: string) => q.get(key) || undefined;
  return { q: get('q')?.trim(), state: get('state'), topic: get('topic'), strategy: get('strategy'), series: get('series'), accountId: Number(get('account')) || undefined, type: get('type'), image: get('image'), check: get('check'),
    similar: get('similar'), origin: get('origin'), materialId: Number(get('material')) || undefined };
}

const idList = (v: unknown): number[] | null =>
  Array.isArray(v) && v.length > 0 && v.length <= 20_000 && v.every(n => Number.isInteger(n) && n > 0) ? v : null;

/** ?q= state= topic= strategy= series= account= type= image= check= similar= origin= material= page= ; ids=1 → only the ids of every match */
export async function GET(req: NextRequest) {
  const g = guardOwner(req, false);
  if ('res' in g) return g.res;
  const q = req.nextUrl.searchParams;
  const filter = filterFrom(q);
  if (q.get('ids')) return NextResponse.json({ ids: matchingIds(g.owner, filter) });
  return NextResponse.json({ ...listItems(g.owner, filter, Math.floor(Number(q.get('page')) || 0)), terms: listTerms(g.owner) });
}

/** Body: { accountId, items } (from the import preview) */
export async function POST(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  if (Number(req.headers.get('content-length') || 0) > MAX_BODY) return NextResponse.json({ error: `太大了，一次最多 ${MAX_ITEMS_PER_IMPORT} 篇` }, { status: 413 });
  const body = await req.json().catch(() => null) as { accountId?: unknown; items?: unknown } | null;
  return sendResult(importItems(g.owner, body?.accountId, body?.items));
}

/** Body: { ids, patch } or { ids, action: 'recall' } (收回庫裡) */
export async function PATCH(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  const body = await req.json().catch(() => null) as { ids?: unknown; patch?: unknown; action?: unknown } | null;
  const ids = idList(body?.ids);
  if (!ids) return NextResponse.json({ error: '沒有選到文章' }, { status: 400 });
  if (body?.action === 'recall') return sendResult({ ok: { changed: recallItems(g.owner, ids) } });
  if (!body?.patch || typeof body.patch !== 'object') return NextResponse.json({ error: '沒有要改的' }, { status: 400 });
  return sendResult(updateItems(g.owner, ids, body.patch as ItemPatch));
}

/** Body: { ids } */
export async function DELETE(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  const ids = idList((await req.json().catch(() => null) as { ids?: unknown } | null)?.ids);
  if (!ids) return NextResponse.json({ error: '沒有選到文章' }, { status: 400 });
  return sendResult({ ok: { changed: deleteItems(g.owner, ids) } });
}
