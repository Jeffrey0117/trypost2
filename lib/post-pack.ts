import path from 'node:path';
import { readZip } from './zip';

// 貼文包: a day (or days) of posts written somewhere else (ChatGPT etc.), handed over as a .zip with posts.md
// and its pictures, or posts.md alone. Format (times are Taiwan time):
//
//   # 2026-12-24            ← a day
//   account: htmlcat_2026   ← optional: which account it is for (preselected on the import page)
//   platform: threads       ← optional
//   ## 07:00                ← a post at that time (also "## 2026-12-24 07:00")
//   image: images/01.png    ← optional, right under the time: none, or one or more paths (comma separated)
//   the text …

export type PackPost = { at: number; text: string; images: string[] };
export type Pack = { account: string; platform: string; posts: PackPost[]; problems: string[] };

const DAY = /^#\s+(\d{4})-(\d{1,2})-(\d{1,2})\s*$/;
const TIME = /^##\s+(?:(\d{4})-(\d{1,2})-(\d{1,2})\s+)?(\d{1,2}):(\d{2})\s*$/;
const FIELD = /^(account|platform|image|images)\s*[:：]\s*(.*?)\s*$/i;

const pad = (n: string) => n.padStart(2, '0');
// NaN for a day or time that does not exist (2027-02-29, 24:10), which Date.parse would quietly roll over
function taipei(y: string, m: string, d: string, hh: string, mm: string): number {
  const at = Date.parse(`${y}-${pad(m)}-${pad(d)}T${pad(hh)}:${mm}:00+08:00`);
  const back = new Date(at + 8 * 3600_000);
  const same = back.getUTCFullYear() === +y && back.getUTCMonth() + 1 === +m && back.getUTCDate() === +d && back.getUTCHours() === +hh && back.getUTCMinutes() === +mm;
  return same ? at : NaN;
}

/** Read posts.md. Image paths come back as written (relative to posts.md). */
export function parsePostsMd(md: string): Pack {
  const pack: Pack = { account: '', platform: '', posts: [], problems: [] };
  let day: string[] | null = null;
  let post: (PackPost & { lines: string[] }) | null = null;
  const finish = () => {
    if (!post) return;
    pack.posts.push({ at: post.at, text: post.lines.join('\n').trim(), images: post.images });
    post = null;
  };
  for (const line of md.replace(/^﻿/, '').replace(/\r/g, '').split('\n')) {
    const d = DAY.exec(line);
    if (d) { finish(); day = d.slice(1, 4); continue; }
    const t = TIME.exec(line);
    if (t) {
      finish();
      const date = t[1] ? t.slice(1, 4) : day;
      if (!date) { pack.problems.push(`「${line.trim()}」前面沒有日期（# 2026-12-24）`); continue; }
      const at = taipei(date[0], date[1], date[2], t[4], t[5]);
      if (!Number.isFinite(at)) { pack.problems.push(`「${line.trim()}」日期或時間不對`); continue; }
      post = { at, text: '', images: [], lines: [] };
      continue;
    }
    const f = FIELD.exec(line);
    const key = f?.[1].toLowerCase();
    if (f && !post && (key === 'account' || key === 'platform')) {
      if (key === 'account') pack.account = f[2].replace(/^@/, '');
      else pack.platform = f[2].toLowerCase();
      continue;
    }
    if (!post) continue;
    // image: only counts before the text starts, so a post can still say "image: …" in its body
    if (f && (key === 'image' || key === 'images') && post.lines.every(l => !l.trim())) {
      if (!/^(none|無|沒有)?$/i.test(f[2])) post.images.push(...f[2].split(/[,，]/).map(s => s.trim()).filter(Boolean));
      continue;
    }
    post.lines.push(line);
  }
  finish();
  if (!pack.posts.length && !pack.problems.length) pack.problems.push('沒找到貼文（每篇要用「## 07:00」這種時間開頭）');
  return pack;
}

export interface PackFiles {
  md: string;
  isZip: boolean;
  /** A picture path as written in the .md → its full name in the zip, or null when it is not there. */
  find: (image: string) => string | null;
  bytes: (fullName: string) => Buffer;
}

/** A .zip with posts.md (+ pictures), or a bare .md / .txt. */
export function openPack(file: Buffer, fileName: string): PackFiles {
  const isZip = file.subarray(0, 2).toString('latin1') === 'PK';
  if (!isZip) {
    if (!/\.(md|txt)$/i.test(fileName)) throw new Error('要 .zip（posts.md + 圖片）或 posts.md');
    return { md: file.toString('utf8'), isZip, find: () => null, bytes: () => { throw new Error('沒有圖片'); } };
  }
  const files = readZip(file, { maxFiles: 3000, maxTotal: 200 * 1024 * 1024 });
  const mds = [...files.keys()].filter(n => /\.md$/i.test(n) && !n.startsWith('__MACOSX/'));
  const mdName = mds.filter(n => /(^|\/)posts\.md$/i.test(n)).sort((x, y) => x.length - y.length)[0] ?? (mds.length === 1 ? mds[0] : '');
  if (!mdName) throw new Error('壓縮檔裡要有 posts.md');
  const dir = path.posix.dirname(mdName);
  return {
    md: files.get(mdName)!.toString('utf8'), isZip,
    find: image => {
      const full = path.posix.normalize(path.posix.join(dir === '.' ? '' : dir, image.replace(/\\/g, '/')));
      return files.has(full) ? full : null;
    },
    bytes: name => files.get(name)!,
  };
}

/** 指定時間的貼文包: the posts and the picture bytes they point at. */
export function readPack(file: Buffer, fileName: string): { pack: Pack; images: Map<string, Buffer> } {
  return packFrom(openPack(file, fileName));
}

export function packFrom(files: PackFiles): { pack: Pack; images: Map<string, Buffer> } {
  const pack = parsePostsMd(files.md);
  if (!files.isZip) {
    const withImages = pack.posts.filter(p => p.images.length).length;
    if (withImages) pack.problems.push(`有 ${withImages} 篇要附圖，但只收到 posts.md：把圖片和它一起壓成 zip`);
    return { pack: { ...pack, posts: pack.posts.map(p => ({ ...p, images: [] })) }, images: new Map() };
  }
  const images = new Map<string, Buffer>();
  const posts = pack.posts.map(p => {
    const found: string[] = [];
    for (const img of p.images) {
      const full = files.find(img);
      if (!full) { pack.problems.push(`找不到圖片 ${img}`); continue; }
      images.set(full, files.bytes(full));
      found.push(full);
    }
    return { ...p, images: found };
  });
  return { pack: { ...pack, posts }, images };
}
