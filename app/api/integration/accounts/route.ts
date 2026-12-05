import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { integrationOwner } from '@/lib/integration';
import { listAccounts } from '@/lib/accounts';

/** Which accounts the owner's tool can post to (also a quick "is my key right?" check). */
export async function GET(req: NextRequest) {
  const owner = integrationOwner(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  initDB();
  return NextResponse.json({
    accounts: listAccounts(owner).map(a => ({ platform: a.platform, username: a.username, name: a.display_name, avatar: a.avatar_url })),
  });
}
