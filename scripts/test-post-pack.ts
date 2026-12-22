// 貼文包: reading posts.md and a zip of posts.md + pictures. Run: npm run test:pack
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { parsePostsMd, readPack } from '../lib/post-pack';
import { readZip } from '../lib/zip';

const at = (s: string) => Date.parse(`${s}+08:00`);

// a real zip, built by hand: stored or deflated entries, central directory, UTF-8 names
function makeZip(entries: [string, Buffer][], deflate: boolean): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const packed = deflate ? zlib.deflateRawSync(data) : data;
    const nameBuf = Buffer.from(name, 'utf8');
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(0x800, 6); head.writeUInt16LE(deflate ? 8 : 0, 8);
    head.writeUInt32LE(zlib.crc32(data), 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(nameBuf.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(0x800, 8); cen.writeUInt16LE(deflate ? 8 : 0, 10);
    cen.writeUInt32LE(zlib.crc32(data), 16); cen.writeUInt32LE(packed.length, 20); cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt32LE(offset, 42);
    locals.push(head, nameBuf, packed);
    centrals.push(cen, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const MD = `# 2026-12-24
account: @htmlcat_2026
platform: Threads

## 07:00

image: none

我現在睡不著覺。

因為我發現 Scriptable 搭配 AI 太好用了。

## 8:30

image: images/01.png, images/02.png

圖片兩張
image: 這行是內文

## 2026-12-25 23:00

隔天的
`;

// posts.md: day + times in Taiwan time, optional account/platform, images only right under the time
const pack = parsePostsMd(`﻿${MD.replace(/\n/g, '\r\n')}`);
assert.equal(pack.account, 'htmlcat_2026');
assert.equal(pack.platform, 'threads');
assert.deepEqual(pack.problems, []);
assert.deepEqual(pack.posts.map(p => p.at), [at('2026-12-24T07:00:00'), at('2026-12-24T08:30:00'), at('2026-12-25T23:00:00')]);
assert.equal(pack.posts[0].text, '我現在睡不著覺。\n\n因為我發現 Scriptable 搭配 AI 太好用了。');
assert.deepEqual(pack.posts[0].images, []);
assert.deepEqual(pack.posts[1].images, ['images/01.png', 'images/02.png']);
assert.equal(pack.posts[1].text, '圖片兩張\nimage: 這行是內文', 'image: after the text starts is text');
assert.equal(pack.posts[2].text, '隔天的');

// mistakes come back as problems, not a crash
assert.match(parsePostsMd('## 07:00\nhi').problems[0], /沒有日期/);
assert.match(parsePostsMd('隨便寫寫').problems[0], /沒找到貼文/);
assert.match(parsePostsMd('# 2026-13-40\n## 07:00\nx').problems[0], /不對/);
assert.match(parsePostsMd('# 2027-02-29\n## 07:00\nx').problems[0], /不對/, 'no rolling over to 03-01');
assert.match(parsePostsMd('# 2026-12-24\n## 24:10\nx').problems[0], /不對/);

// zip: posts.md in a folder, pictures relative to it, stored and deflated; a missing picture is reported
const png = Buffer.from('89504e470d0a1a0a0000', 'hex');
for (const deflate of [false, true]) {
  const zip = makeZip([['pack 中文/posts.md', Buffer.from(MD)], ['pack 中文/images/01.png', png], ['__MACOSX/pack/x.md', Buffer.from('x')]], deflate);
  assert.equal(readZip(zip).get('pack 中文/images/01.png')?.toString('hex'), png.toString('hex'));
  const { pack: zp, images } = readPack(zip, 'whatever.zip');
  assert.equal(zp.posts.length, 3);
  assert.deepEqual(zp.posts[1].images, ['pack 中文/images/01.png'], 'found picture kept, missing one dropped');
  assert.deepEqual(zp.problems, ['找不到圖片 images/02.png']);
  assert.equal(images.size, 1);
}

// a bare posts.md works for words; pictures it names are flagged
const bare = readPack(Buffer.from(MD), 'posts.md');
assert.equal(bare.pack.posts.length, 3);
assert.deepEqual(bare.pack.posts[1].images, []);
assert.match(bare.pack.problems[0], /壓成 zip/);
assert.throws(() => readPack(Buffer.from('hi'), 'a.png'), /zip/);
assert.throws(() => readPack(Buffer.from('PK not a zip'), 'a.zip'), /不是 zip/);
assert.throws(() => readPack(makeZip([['a.txt', Buffer.from('x')]], false), 'a.zip'), /posts\.md/);
// a stored entry whose header claims a smaller size than its data is refused (the size cap counts headers)
const lying = makeZip([['posts.md', Buffer.from(MD)]], false);
const cen = lying.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
lying.writeUInt32LE(1, cen + 24);
assert.throws(() => readZip(lying), /壞了/);

console.log('post-pack: all passed');
