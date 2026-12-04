import { NextRequest, NextResponse } from 'next/server';
import { requireSameOrigin } from '@/lib/auth';

export async function POST(req: NextRequest) {
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });
  const response = NextResponse.json({ success: true });
  response.cookies.set('auth-token', '', { path: '/', maxAge: 0 });
  return response;
}
