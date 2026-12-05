import { NextRequest, NextResponse } from 'next/server';
import { initDB } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { buildReport, RANGE_KEYS, type RangeKey } from '@/lib/insights-report';

/** GET ?range=7d|30d|90d|month|lastmonth — 成效報表 + 粉絲成長 for the signed-in owner. */
export async function GET(req: NextRequest) {
  const session = requireUser(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  initDB();
  const asked = req.nextUrl.searchParams.get('range') as RangeKey | null;
  const key: RangeKey = asked && RANGE_KEYS.includes(asked) ? asked : 'month';
  return NextResponse.json(buildReport(session.sub, key));
}
