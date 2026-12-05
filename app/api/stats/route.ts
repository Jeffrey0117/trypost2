import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { ownerOverview } from '@/lib/stats';

/** The signed-in person's overview numbers (posts, auto-reply, comment times). */
export async function GET(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  initDB();
  return NextResponse.json(ownerOverview(session.sub));
}
