import fs from 'node:fs';
import { Readable } from 'node:stream';
import { NextResponse } from 'next/server';
import { mediaFile } from '@/lib/media';

// Public on purpose: Threads and Instagram download the image or video from this URL when publishing.
// Videos are streamed and honour Range requests (Meta's fetcher and browsers' <video> use them).
const stream = (file: string, start?: number, end?: number) =>
  Readable.toWeb(fs.createReadStream(file, { start, end })) as unknown as ReadableStream;

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const media = mediaFile(name);
  if (!media) return NextResponse.json({ error: 'not found' }, { status: 404 });
  const headers: Record<string, string> = { 'Content-Type': media.type, 'Cache-Control': 'public, max-age=31536000, immutable', 'Accept-Ranges': 'bytes' };

  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(media.size - Number(range[2]), 0);
    const end = range[1] && range[2] ? Math.min(Number(range[2]), media.size - 1) : media.size - 1;
    if (start >= media.size || start > end) return new NextResponse(null, { status: 416, headers: { 'Content-Range': `bytes */${media.size}` } });
    return new NextResponse(stream(media.file, start, end), {
      status: 206,
      headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${media.size}`, 'Content-Length': String(end - start + 1) },
    });
  }
  return new NextResponse(stream(media.file), { headers: { ...headers, 'Content-Length': String(media.size) } });
}
