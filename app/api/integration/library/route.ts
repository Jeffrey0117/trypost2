import { NextRequest, NextResponse } from 'next/server';
import { listAccounts } from '@/lib/accounts';
import { sendResult } from '@/lib/api-guard';
import { initDB } from '@/lib/db';
import { integrationOwner } from '@/lib/integration';
import { importItems } from '@/lib/library';
import { discardImages, MAX_IMAGES, saveImage } from '@/lib/media';

/**
 * A draft for 內容庫 from the owner's own tool. It is always saved on hold (暫停): only the owner lets it go, in the dashboard.
 * Multipart fields:
 *   account   username; platform (threads | instagram, default threads)
 *   caption   the words
 *   reply     optional, repeatable: follow-up replies (Threads)
 *   file      optional, repeatable: images
 * Returns { added, skipped }: skipped = the same post is already in the library, in the queue or out.
 */
export async function POST(req: NextRequest) {
  const owner = integrationOwner(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  initDB();
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: '要用 multipart 上傳' }, { status: 400 });

  const platform = form.get('platform') ?? 'threads';
  if (platform !== 'threads' && platform !== 'instagram') return NextResponse.json({ error: 'platform 只能是 threads 或 instagram' }, { status: 400 });
  const username = String(form.get('account') || '').replace(/^@/, '').trim().toLowerCase();
  const account = listAccounts(owner).find(a => a.platform === platform && a.username.toLowerCase() === username);
  if (!account) return NextResponse.json({ error: `trypost2 沒有連 ${platform} @${username}` }, { status: 404 });

  const text = form.get('caption');
  const replies = form.getAll('reply');
  if (typeof text !== 'string' || !text.trim()) return NextResponse.json({ error: '沒有正文' }, { status: 400 });
  if (replies.some(r => typeof r !== 'string')) return NextResponse.json({ error: '留言要是文字' }, { status: 400 });
  const files = form.getAll('file').filter((f): f is File => typeof f !== 'string');
  if (files.length > MAX_IMAGES) return NextResponse.json({ error: `最多 ${MAX_IMAGES} 張圖` }, { status: 400 });

  const media: string[] = [];
  const refuse = (error: string) => {
    discardImages(owner, media);
    return NextResponse.json({ error }, { status: 400 });
  };
  for (const file of files) {
    const saved = await saveImage(owner, Buffer.from(await file.arrayBuffer()));
    if ('error' in saved) return refuse(`${file.name}: ${saved.error}`);
    media.push(saved.name);
  }
  const result = importItems(owner, account.id, [{ text, media, replies: replies.map(String) }], { draft: true });
  if ('error' in result) return refuse(result.error);
  if (!result.ok.added) discardImages(owner, media);
  return sendResult({ ok: { added: result.ok.added, skipped: result.ok.skipped } });
}
