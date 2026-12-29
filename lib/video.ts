import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA_DIR, getDb } from './db';

// Videos for Reels / Threads video. Every upload becomes an H.264 + AAC MP4 with the index at the front,
// which both platforms accept; files that already are that are only repackaged (fast), others are converted.
const run = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';
// turbopackIgnore on every MEDIA_DIR join: without it the build reads all uploaded pictures and videos (6.5 GB, 80 s).
const MEDIA_DIR = path.join(/* turbopackIgnore: true */ DATA_DIR, 'media');
// Uploads pass through Cloudflare, which refuses request bodies over 100MB.
export const MAX_VIDEO_BYTES = 95 * 1024 * 1024;
const MAX_EDGE = 1920;

interface Probe { duration: number; width: number; height: number; videoCodec: string; audioCodec: string | null; format: string }

function looksLikeVideo(bytes: Buffer): boolean {
  // MP4 and MOV both carry an "ftyp" box at byte 4.
  return bytes.length > 12 && bytes.subarray(4, 8).toString('latin1') === 'ftyp';
}

async function probe(file: string): Promise<Probe> {
  const { stdout } = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration,format_name:stream=codec_type,codec_name,width,height', '-of', 'json', file], { timeout: 30_000, windowsHide: true });
  const data = JSON.parse(stdout) as { format?: { duration?: string; format_name?: string }; streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number }[] };
  const video = data.streams?.find(s => s.codec_type === 'video');
  if (!video) throw new Error('沒有畫面');
  const audio = data.streams?.find(s => s.codec_type === 'audio');
  return {
    duration: Number(data.format?.duration || 0), width: video.width || 0, height: video.height || 0,
    videoCodec: video.codec_name || '', audioCodec: audio?.codec_name || null, format: data.format?.format_name || '',
  };
}

function ffmpegArgs(input: string, output: string, info: Probe): string[] {
  const fits = info.videoCodec === 'h264' && (info.audioCodec === null || info.audioCodec === 'aac') && Math.max(info.width, info.height) <= MAX_EDGE;
  if (fits) return ['-y', '-i', input, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-movflags', '+faststart', output];
  return [
    '-y', '-i', input, '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', `scale='if(gt(iw,ih),min(${MAX_EDGE},iw),-2)':'if(gt(iw,ih),-2,min(${MAX_EDGE},ih))',format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-r', '30',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-movflags', '+faststart', output,
  ];
}

export async function saveVideo(ownerId: string, bytes: Buffer): Promise<{ name: string; duration: number } | { error: string }> {
  if (bytes.length === 0) return { error: '檔案是空的' };
  if (bytes.length > MAX_VIDEO_BYTES) return { error: '影片最大 95MB' };
  if (!looksLikeVideo(bytes)) return { error: '影片只收 MP4 或 MOV' };
  const id = crypto.randomBytes(16).toString('hex');
  const temp = path.join(os.tmpdir(), `tp-upload-${id}`);
  const name = `${id}.mp4`;
  const target = path.join(/* turbopackIgnore: true */ MEDIA_DIR, name);
  fs.writeFileSync(temp, bytes);
  try {
    const info = await probe(temp);
    if (info.duration < 3) return { error: '影片至少要 3 秒' };
    if (info.duration > 15 * 60) return { error: '影片最長 15 分鐘' };
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    // windowsHide: 伺服器在 Windows 上跑, 不加會閃一個 ffmpeg 黑視窗
    await run(FFMPEG, ffmpegArgs(temp, target, info), { timeout: 5 * 60_000, windowsHide: true });
    getDb().prepare('INSERT INTO media (name, owner_id, created_at, duration) VALUES (?, ?, ?, ?)').run(name, ownerId, Date.now(), info.duration);
    return { name, duration: info.duration };
  } catch (error) {
    fs.rmSync(target, { force: true });
    const missing = error instanceof Error && 'code' in error && (error as { code?: string }).code === 'ENOENT';
    return { error: missing ? '伺服器沒裝 ffmpeg，影片處理不了' : '這支影片讀不出來，換一支試試' };
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

export const isVideoName = (name: string) => name.endsWith('.mp4');

export function videoDuration(name: string): number {
  const row = getDb().prepare('SELECT duration FROM media WHERE name = ?').get(name) as { duration: number | null } | undefined;
  return row?.duration ?? 0;
}
