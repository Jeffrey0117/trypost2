import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { addCard, ownerOfToken, startAiWrite } from '@/lib/cards';

const MAX_BODY = 4_000_000;

/**
 * The XCard userscript (on x.com) hands a post + replies over. Header X-Card-Token = the user's 連線碼.
 * Body { data, url }. AI starts writing right away, so it is usually done by the time the page is opened.
 */
export async function POST(req: NextRequest) {
  initDB();
  const owner = ownerOfToken(req.headers.get('x-card-token') || '');
  if (!owner) return NextResponse.json({ error: '連線碼不對，到 PooPi 的「圖卡」頁重新複製' }, { status: 401 });
  if (Number(req.headers.get('content-length') || 0) > MAX_BODY) return NextResponse.json({ error: '資料太大' }, { status: 413 });
  const text = await req.text().catch(() => '');
  if (text.length > MAX_BODY) return NextResponse.json({ error: '資料太大' }, { status: 413 });
  let body: { data?: unknown; url?: unknown } | null = null;
  try { body = JSON.parse(text); } catch { /* handled below */ }
  const r = addCard(owner, body?.data, body?.url);
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 });
  startAiWrite(owner, r.ok);
  return NextResponse.json({ id: r.ok });
}
