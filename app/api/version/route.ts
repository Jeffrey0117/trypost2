import { NextResponse } from 'next/server';

// Which build is running. The page compares it with the build it was loaded from and reloads itself after a deploy.
// Public on purpose: it is a timestamp, nothing else.
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json({ build: process.env.NEXT_PUBLIC_BUILD_STAMP ?? '' }, { headers: { 'Cache-Control': 'no-store' } });
}
