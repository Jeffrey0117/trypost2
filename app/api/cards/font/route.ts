import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';

// 圖卡的字: Noto Sans TC, only the characters this card uses (Google Fonts `text=` subset), fonts inlined
// as data: URLs. The site's CSP blocks Google Fonts in the browser, and the PNG export needs the font
// embedded anyway, so the server fetches it once and the page gets plain CSS back.

const GOOGLE = 'https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@500;700;900&text=';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
const MAX_CHARS = 1500;
const cache = new Map<string, string>();
const CACHE_MAX = 40;

async function build(chars: string): Promise<string> {
  const res = await fetch(GOOGLE + encodeURIComponent(chars), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`font css ${res.status}`);
  let css = await res.text();
  const urls = [...new Set([...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map(m => m[1]))];
  const files = await Promise.all(urls.map(async u => {
    const r = await fetch(u, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`font file ${r.status}`);
    return `data:font/woff2;base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
  }));
  urls.forEach((u, i) => { css = css.split(u).join(files[i]); });
  return css;
}

export async function POST(req: NextRequest) {
  if (!requireUser(req)) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  const body = await req.json().catch(() => null) as { text?: unknown } | null;
  const chars = [...new Set([...String(body?.text ?? '')].filter(c => c.trim()))].sort().slice(0, MAX_CHARS).join('');
  if (!chars) return new NextResponse('', { headers: { 'Content-Type': 'text/css; charset=utf-8' } });
  const key = crypto.createHash('sha1').update(chars).digest('hex');
  let css = cache.get(key);
  if (!css) {
    try {
      css = await build(chars);
    } catch {
      return NextResponse.json({ error: '字型抓不到，先用系統字' }, { status: 502 });
    }
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
    cache.set(key, css);
  }
  return new NextResponse(css, { headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'private, max-age=86400' } });
}
