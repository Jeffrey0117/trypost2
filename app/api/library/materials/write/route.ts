import { NextRequest, NextResponse } from 'next/server';
import { guardOwner } from '@/lib/api-guard';
import { cleanOptions, startWriting } from '@/lib/library-ai';

// AI 寫文: body { id, count, accountId, topic?, series?, strategies?, direction? }. Runs in the background;
// GET /api/library/materials shows its progress (ai_status / ai_note).

export async function POST(req: NextRequest) {
  const g = guardOwner(req, true);
  if ('res' in g) return g.res;
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '沒有選到素材' }, { status: 400 });
  const options = cleanOptions(body);
  if ('error' in options) return NextResponse.json(options, { status: 400 });
  const started = startWriting(g.owner, id, options.ok);
  if ('error' in started) return NextResponse.json(started, { status: 400 });
  return NextResponse.json({ ok: true });
}
