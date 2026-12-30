import { NextRequest, NextResponse } from 'next/server';
import { sendResult } from '@/lib/api-guard';
import { initDB } from '@/lib/db';
import { integrationOwner } from '@/lib/integration';
import { addTerm, listTerms } from '@/lib/library-terms';

// 發文形式 for the owner's own tools: read the list, add to it. Changing and deleting stay in the dashboard.

/** { forms: [{ id, name, note }] } */
export async function GET(req: NextRequest) {
  const owner = integrationOwner(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  initDB();
  return NextResponse.json({ forms: listTerms(owner).filter(t => t.kind === 'form').map(({ id, name, note }) => ({ id, name, note })) });
}

/** Body: { name, note } */
export async function POST(req: NextRequest) {
  const owner = integrationOwner(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  initDB();
  const body = await req.json().catch(() => null) as { name?: unknown; note?: unknown } | null;
  return sendResult(addTerm(owner, 'form', body?.name, body?.note));
}
