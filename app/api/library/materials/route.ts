import { NextRequest, NextResponse } from 'next/server';
import { guardOwner, sendResult } from '@/lib/api-guard';
import { listTerms } from '@/lib/library-terms';
import { addMaterial, listMaterials, removeMaterial, updateMaterial, type MaterialInput } from '@/lib/materials';

// 研究素材庫: GET the list (+ the tag lists) (?q= kind= type= check=todo), POST one, PATCH { id, patch }, DELETE { id }.

export async function GET(req: NextRequest) {
  const g = guardOwner(req, false);
  if ('res' in g) return g.res;
  const q = req.nextUrl.searchParams;
  const get = (key: string) => q.get(key)?.trim() || undefined;
  return NextResponse.json({ materials: listMaterials(g.owner, { q: get('q'), kind: get('kind'), type: get('type'), check: get('check') }), terms: listTerms(g.owner) });
}

export async function POST(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  const body = await req.json().catch(() => null) as MaterialInput | null;
  if (!body || typeof body !== 'object') return NextResponse.json({ error: '資料格式不對' }, { status: 400 });
  return sendResult(addMaterial(g.owner, body));
}

export async function PATCH(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  const body = await req.json().catch(() => null) as { id?: unknown; patch?: unknown } | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0 || !body?.patch || typeof body.patch !== 'object') return NextResponse.json({ error: '沒有要改的' }, { status: 400 });
  return sendResult(updateMaterial(g.owner, id, body.patch as MaterialInput));
}

export async function DELETE(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  const id = Number((await req.json().catch(() => null) as { id?: unknown } | null)?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '沒有選到素材' }, { status: 400 });
  return removeMaterial(g.owner, id) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: '找不到這筆素材，或它正在寫文' }, { status: 400 });
}
