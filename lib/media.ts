import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getDb } from './db';

// Threads fetches images by URL, so uploads are served publicly under unguessable names.
// Threads accepts JPEG and PNG up to 8 MB; a carousel holds at most 20 items.
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_IMAGES = 20;
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const NAME_PATTERN = /^[a-f0-9]{32}\.(jpg|png)$/;

function detectType(bytes: Buffer): 'jpg' | 'png' | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  return null;
}

export function saveImage(ownerId: string, bytes: Buffer): { name: string } | { error: string } {
  if (bytes.length === 0) return { error: '檔案是空的' };
  if (bytes.length > MAX_IMAGE_BYTES) return { error: '圖片最大 8MB' };
  const ext = detectType(bytes);
  if (!ext) return { error: 'Threads 只收 JPG 或 PNG' };
  const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  fs.writeFileSync(path.join(MEDIA_DIR, name), bytes);
  getDb().prepare('INSERT INTO media (name, owner_id, created_at) VALUES (?, ?, ?)').run(name, ownerId, Date.now());
  return { name };
}

export function readImage(name: string): { bytes: Buffer; type: string } | null {
  if (!NAME_PATTERN.test(name)) return null;
  const file = path.join(MEDIA_DIR, name);
  if (!fs.existsSync(file)) return null;
  return { bytes: fs.readFileSync(file), type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' };
}

/** Accepts only names this owner uploaded; returns null when any is foreign or malformed. */
export function validateOwnedMedia(ownerId: string, value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_IMAGES) return null;
  const names = value.filter((v): v is string => typeof v === 'string' && NAME_PATTERN.test(v));
  if (names.length !== value.length) return null;
  const stmt = getDb().prepare('SELECT 1 FROM media WHERE name = ? AND owner_id = ?');
  return names.every(name => stmt.get(name, ownerId)) ? names : null;
}

export function publicImageUrl(name: string): string {
  const origin = (process.env.APP_PUBLIC_URL || process.env.NEXTAUTH_URL || '').replace(/\/$/, '');
  if (!origin) throw new Error('APP_PUBLIC_URL 沒設定，Threads 抓不到圖片');
  return `${origin}/api/media/${name}`;
}
