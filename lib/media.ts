import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { DATA_DIR, getDb } from './db';

// Threads and Instagram fetch images by URL, so uploads are served publicly under unguessable names.
// Everything is stored as JPEG: Instagram publishes JPEG only, Threads takes it too.
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_IMAGES = 20;
// turbopackIgnore on every MEDIA_DIR join: without it the build reads all uploaded pictures and videos (6.5 GB, 80 s).
const MEDIA_DIR = path.join(/* turbopackIgnore: true */ DATA_DIR, 'media');
const NAME_PATTERN = /^[a-f0-9]{32}\.(jpg|png|mp4)$/;
const SERVE_PATTERN = /^[a-f0-9]{32}(-ig|-story)?\.(jpg|png|mp4)$/;
const MAX_EDGE = 2160;
// Instagram feed images must sit between 4:5 (portrait) and 1.91:1 (landscape).
const IG_MIN_RATIO = 4 / 5;
const IG_MAX_RATIO = 1.91;

function looksLikeImage(bytes: Buffer): boolean {
  const jpg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return jpg || png;
}

export async function saveImage(ownerId: string, bytes: Buffer): Promise<{ name: string } | { error: string }> {
  if (bytes.length === 0) return { error: '檔案是空的' };
  if (bytes.length > MAX_IMAGE_BYTES) return { error: '圖片最大 8MB' };
  if (!looksLikeImage(bytes)) return { error: '只收 JPG 或 PNG' };
  let jpeg: Buffer;
  try {
    jpeg = await sharp(bytes).rotate().resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
  } catch {
    return { error: '這張圖讀不出來，換一張試試' };
  }
  const name = `${crypto.randomBytes(16).toString('hex')}.jpg`;
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  fs.writeFileSync(path.join(/* turbopackIgnore: true */ MEDIA_DIR, name), jpeg);
  getDb().prepare('INSERT INTO media (name, owner_id, created_at) VALUES (?, ?, ?)').run(name, ownerId, Date.now());
  return { name };
}

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4' };

/** A stored upload, for serving. Videos are streamed (with range support), so this returns the path, not the bytes. */
/** Takes back pictures saveImage just stored, when the post they were for was not saved. Never for a picture a post may use. */
export function discardImages(ownerId: string, names: string[]): void {
  for (const name of names) {
    if (!/^[0-9a-f]{32}\.jpg$/.test(name)) continue;
    if (!getDb().prepare('DELETE FROM media WHERE name = ? AND owner_id = ?').run(name, ownerId).changes) continue;
    fs.rmSync(path.join(/* turbopackIgnore: true */ MEDIA_DIR, name), { force: true });
  }
}

export function mediaFile(name: string): { file: string; size: number; type: string } | null {
  if (!SERVE_PATTERN.test(name)) return null;
  const file = path.join(/* turbopackIgnore: true */ MEDIA_DIR, name);
  if (!fs.existsSync(file)) return null;
  return { file, size: fs.statSync(file).size, type: TYPES[name.split('.').pop() as string] };
}

/**
 * Instagram rejects images outside 4:5..1.91:1 (a phone screenshot is 9:16).
 * Returns a name Instagram accepts: the original when it fits, otherwise a copy padded with white.
 */
export async function instagramSafeImage(name: string): Promise<string> {
  if (!NAME_PATTERN.test(name)) throw new Error('圖片名稱不對');
  const source = path.join(/* turbopackIgnore: true */ MEDIA_DIR, name);
  const image = sharp(fs.readFileSync(source));
  const { width = 0, height = 0 } = await image.metadata();
  const ratio = width / height;
  const isJpeg = name.endsWith('.jpg');
  if (isJpeg && ratio >= IG_MIN_RATIO && ratio <= IG_MAX_RATIO) return name;

  const padded = `${name.slice(0, 32)}-ig.jpg`;
  const target = path.join(/* turbopackIgnore: true */ MEDIA_DIR, padded);
  if (fs.existsSync(target)) return padded;
  const canvasW = ratio < IG_MIN_RATIO ? Math.round(height * IG_MIN_RATIO) : width;
  const canvasH = ratio > IG_MAX_RATIO ? Math.round(width / IG_MAX_RATIO) : height;
  const left = Math.floor((canvasW - width) / 2);
  const top = Math.floor((canvasH - height) / 2);
  const out = await image.flatten({ background: '#ffffff' })
    .extend({ left, right: canvasW - width - left, top, bottom: canvasH - height - top, background: '#ffffff' })
    .jpeg({ quality: 90 }).toBuffer();
  fs.writeFileSync(target, out);
  return padded;
}

// IG stories are 9:16. Anything else Instagram crops or letterboxes badly, so the picture is placed whole in the
// middle of a 1080×1920 frame whose background is the same picture, enlarged, blurred and dimmed.
const STORY_W = 1080;
const STORY_H = 1920;

export async function storyImage(name: string): Promise<string> {
  if (!NAME_PATTERN.test(name)) throw new Error('圖片名稱不對');
  const out = `${name.slice(0, 32)}-story.jpg`;
  const target = path.join(/* turbopackIgnore: true */ MEDIA_DIR, out);
  if (fs.existsSync(target)) return out;
  const source = fs.readFileSync(path.join(/* turbopackIgnore: true */ MEDIA_DIR, name));
  const { width = 0, height = 0 } = await sharp(source).metadata();
  // already (about) 9:16: just size it
  if (width && height && Math.abs(width / height - STORY_W / STORY_H) < 0.02) {
    fs.writeFileSync(target, await sharp(source).flatten({ background: '#000000' }).resize(STORY_W, STORY_H, { fit: 'cover' }).jpeg({ quality: 90 }).toBuffer());
    return out;
  }
  const backdrop = await sharp(source).flatten({ background: '#000000' }).resize(STORY_W, STORY_H, { fit: 'cover' })
    .blur(40).modulate({ brightness: 0.6 }).toBuffer();
  const picture = await sharp(source).flatten({ background: '#ffffff' })
    .resize(STORY_W - 80, STORY_H - 400, { fit: 'inside' }).toBuffer();
  const frame = await sharp(backdrop).composite([{ input: picture, gravity: 'center' }]).jpeg({ quality: 90 }).toBuffer();
  fs.writeFileSync(target, frame);
  return out;
}

/** Accepts only names this owner uploaded; returns null when any is foreign or malformed. */
export function validateOwnedMedia(ownerId: string, value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_IMAGES) return null;
  const names = value.filter((v): v is string => typeof v === 'string' && NAME_PATTERN.test(v));
  if (names.length !== value.length) return null;
  // How many videos and images may go together (one video + one cover image) is mediaShapeError's job.
  const stmt = getDb().prepare('SELECT 1 FROM media WHERE name = ? AND owner_id = ?');
  return names.every(name => stmt.get(name, ownerId)) ? names : null;
}

export function publicMediaUrl(name: string): string {
  const origin = (process.env.APP_PUBLIC_URL || process.env.NEXTAUTH_URL || '').replace(/\/$/, '');
  if (!origin) throw new Error('APP_PUBLIC_URL 沒設定，Meta 抓不到檔案');
  return `${origin}/api/media/${name}`;
}
