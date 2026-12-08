import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { listAccounts } from '@/lib/accounts';
import { addBrand, addPlatform, importLegacy, listMatrix, saveEntry } from '@/lib/matrix';

// 矩陣頁: GET the sheet (+ the PooPi accounts that can be linked), POST to add a brand / platform or import the
// old HTML sheet's backup, PATCH to save one row.

const MAX_IMPORT_BYTES = 3_000_000;
type Result<T> = { ok: T } | { error: string };
const reply = <T>(r: Result<T>, extra?: (ok: T) => object) =>
  'error' in r ? NextResponse.json({ error: r.error }, { status: 400 }) : NextResponse.json({ success: true, ...(extra?.(r.ok) ?? {}) });

function guard(req: NextRequest, write: boolean): { owner?: string; res?: NextResponse } {
  const session = requireUser(req);
  if (!session) return { res: NextResponse.json({ error: '請先登入' }, { status: 401 }) };
  if (write && !requireSameOrigin(req)) return { res: NextResponse.json({ error: '請求格式不對' }, { status: 403 }) };
  initDB();
  return { owner: session.sub };
}

export async function GET(req: NextRequest) {
  const g = guard(req, false);
  if (!g.owner) return g.res!;
  const accounts = listAccounts(g.owner).map(a => ({ id: a.id, platform: a.platform, username: a.username, avatar_url: a.avatar_url }));
  return NextResponse.json({ brands: listMatrix(g.owner), accounts });
}

/** Body: { action: 'add_brand', name } | { action: 'add_platform', brandId, name, link } | { action: 'import', data } */
export async function POST(req: NextRequest) {
  const g = guard(req, true);
  if (!g.owner) return g.res!;
  if (Number(req.headers.get('content-length') || 0) > MAX_IMPORT_BYTES) return NextResponse.json({ error: '檔案太大' }, { status: 413 });
  const body = await req.json().catch(() => null) as { action?: unknown; name?: unknown; link?: unknown; brandId?: unknown; data?: unknown } | null;
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  if (body?.action === 'add_brand') return reply(addBrand(g.owner, text(body.name)), id => ({ id }));
  if (body?.action === 'add_platform') return reply(addPlatform(g.owner, Number(body.brandId), text(body.name), text(body.link)));
  if (body?.action === 'import') return reply(importLegacy(g.owner, body.data), rows => ({ rows }));
  return NextResponse.json({ error: '不認得的動作' }, { status: 400 });
}

/** Body: { brandId, name, status?, handle?, url?, accountId? (number, or null to unlink) } */
export async function PATCH(req: NextRequest) {
  const g = guard(req, true);
  if (!g.owner) return g.res!;
  const body = await req.json().catch(() => null) as { brandId?: unknown; name?: unknown; status?: unknown; handle?: unknown; url?: unknown; accountId?: unknown } | null;
  if (!body || typeof body.name !== 'string') return NextResponse.json({ error: '平台不對' }, { status: 400 });
  const { status, handle, url, accountId } = body;
  return reply(saveEntry(g.owner, Number(body.brandId), body.name, { status, handle, url, accountId }));
}
