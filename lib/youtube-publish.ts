import fs from 'node:fs';
import type { AccountToken } from './accounts';
import { mediaFile } from './media';
import { splitMedia } from './post-media';
import type { PublishOutcome } from './meta-publish';

// YouTube: one video per post, sent with a resumable upload (start a session, then PUT the file).
// The first line of the text is the title, the whole text the description. A vertical video under 3 minutes is a Short.
// Uploads go out public (YOUTUBE_PRIVACY to change); videos.insert has its own 100-a-day bucket, no audit needed.
const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';
const MAX_TITLE = 100;
const MAX_DESCRIPTION_BYTES = 5000;
// 22 = People & Blogs, YouTube's catch-all.
const CATEGORY = '22';

// YouTube refuses "<" and ">" in titles and descriptions.
const clean = (text: string) => text.replace(/[<>]/g, '');

export function youtubeTitle(text: string): string {
  const line = clean(text).split('\n').map(l => l.trim()).find(Boolean) ?? '';
  const chars = [...line];
  return chars.length > MAX_TITLE ? chars.slice(0, MAX_TITLE - 1).join('') + '…' : line || 'Shorts';
}

export function youtubeDescription(text: string): string {
  let out = '';
  for (const ch of clean(text).trim()) {
    if (Buffer.byteLength(out + ch) > MAX_DESCRIPTION_BYTES) break;
    out += ch;
  }
  return out;
}

const privacy = () => (['public', 'unlisted', 'private'].includes(process.env.YOUTUBE_PRIVACY || '') ? process.env.YOUTUBE_PRIVACY as string : 'public');

function apiError(data: unknown, fallback: string): string {
  const err = (data as { error?: { message?: string; errors?: { reason?: string }[] } })?.error;
  const reason = err?.errors?.[0]?.reason;
  if (reason === 'quotaExceeded' || reason === 'uploadLimitExceeded') return 'YouTube 今天的上傳額度用完了，明天再發';
  return err?.message || fallback;
}

export async function publishYouTube(account: AccountToken, text: string, media: string[], onCommit?: () => void): Promise<PublishOutcome> {
  const { video } = splitMedia(media);
  const file = video ? mediaFile(video) : null;
  if (!file) return { posted: false, error: 'YouTube 只能發影片', uncertain: false };

  const start = await fetch(UPLOAD, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${account.token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(file.size),
      'X-Upload-Content-Type': 'video/mp4',
    },
    body: JSON.stringify({
      snippet: { title: youtubeTitle(text), description: youtubeDescription(text), categoryId: CATEGORY },
      status: { privacyStatus: privacy(), selfDeclaredMadeForKids: false },
    }),
  }).catch((error: unknown) => ({ error }));
  if ('error' in start) return { posted: false, error: '連不到 YouTube', uncertain: false };
  const session = start.headers.get('location');
  if (!start.ok || !session) return { posted: false, error: apiError(await start.json().catch(() => ({})), 'YouTube 不接受這支影片'), uncertain: false };

  let uploaded: Response;
  onCommit?.();
  try {
    uploaded = await fetch(session, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: fs.readFileSync(file.file) });
  } catch (error) {
    // The bytes may have arrived before the connection dropped: say so rather than upload a second copy.
    return { posted: false, error: error instanceof Error ? error.message : '上傳到一半斷線', uncertain: true };
  }
  const data = await uploaded.json().catch(() => ({})) as { id?: string };
  if (!uploaded.ok || typeof data.id !== 'string') return { posted: false, error: apiError(data, 'YouTube 上傳失敗'), uncertain: false };
  return { posted: true, threadsId: data.id, url: `https://www.youtube.com/shorts/${data.id}` };
}
