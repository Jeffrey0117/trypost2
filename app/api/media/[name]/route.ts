import { NextResponse } from 'next/server';
import { readImage } from '@/lib/media';

// Public on purpose: Threads downloads the image from this URL when publishing.
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const image = readImage(name);
  if (!image) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return new NextResponse(new Uint8Array(image.bytes), {
    headers: { 'Content-Type': image.type, 'Cache-Control': 'public, max-age=31536000, immutable' },
  });
}
