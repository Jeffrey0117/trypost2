import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireSameOrigin, requireUser } from '@/lib/auth';
import { autoReplyStats, deleteRule, listLog, listRules, parseRuleInput, saveRule } from '@/lib/auto-reply-store';

// Auto-reply rules for the signed-in person's own accounts.
export async function GET(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  initDB();
  return NextResponse.json({ rules: listRules(session.sub), log: listLog(session.sub), stats: autoReplyStats(session.sub) });
}

/** Create (no id) or update (with id) a rule. */
export async function POST(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const input = parseRuleInput(await req.json().catch(() => null));
  if ('error' in input) return NextResponse.json(input, { status: 400 });
  const saved = saveRule(session.sub, input);
  if ('error' in saved) return NextResponse.json(saved, { status: 400 });
  return NextResponse.json({ rule: saved });
}

export async function DELETE(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  initDB();
  const id = Number(req.nextUrl.searchParams.get('id'));
  if (!Number.isInteger(id) || !deleteRule(session.sub, id)) return NextResponse.json({ error: '找不到這條規則' }, { status: 404 });
  return NextResponse.json({ success: true });
}
