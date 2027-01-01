import { NextRequest, NextResponse } from 'next/server';
import { listAccounts } from '@/lib/accounts';
import { sendResult } from '@/lib/api-guard';
import { initDB } from '@/lib/db';
import { integrationOwner } from '@/lib/integration';
import { addSnippets, listSnippets } from '@/lib/snippets';

// 海巡 words for the owner's own tools: read the list, add to it. Changing and deleting stay in the dashboard.

/** { snippets: [{ id, account_id, topic, text, copies, copied_at }] } */
export async function GET(req: NextRequest) {
  const owner = integrationOwner(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  initDB();
  return NextResponse.json({ snippets: listSnippets(owner) });
}

/** Body: { account, items: [{ topic, text }] } → { added, skipped } */
export async function POST(req: NextRequest) {
  const owner = integrationOwner(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  initDB();
  const body = await req.json().catch(() => null) as { account?: unknown; items?: unknown } | null;
  if (!body) return NextResponse.json({ error: '資料格式不對' }, { status: 400 });
  const username = String(body.account ?? '').replace(/^@/, '').trim().toLowerCase();
  const account = listAccounts(owner).find(a => a.platform === 'threads' && a.username.toLowerCase() === username);
  if (!account) return NextResponse.json({ error: `trypost2 沒有連 threads @${username}` }, { status: 404 });
  return sendResult(addSnippets(owner, account.id, body.items));
}
