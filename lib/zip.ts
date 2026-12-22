import zlib from 'node:zlib';

// Just enough of a .zip reader for a post pack (posts.md + its pictures): stored and deflated files, no
// encryption, no zip64. Reads the central directory, so streamed zips (sizes after the data) work too.

export type ZipLimits = { maxFiles: number; maxTotal: number };
const DEFAULTS: ZipLimits = { maxFiles: 300, maxTotal: 200 * 1024 * 1024 };

/** name → bytes for every file (folders skipped). Throws a readable error on anything it cannot read. */
export function readZip(buf: Buffer, limits: ZipLimits = DEFAULTS): Map<string, Buffer> {
  const eocd = findEnd(buf);
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  if (count > limits.maxFiles) throw new Error(`壓縮檔裡太多檔案（最多 ${limits.maxFiles} 個）`);
  const files = new Map<string, Buffer>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw new Error('壓縮檔壞了');
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const packed = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const skip = nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    // bit 11 = UTF-8 name; zips made on Windows without it are usually plain ASCII anyway
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString(flags & 0x800 ? 'utf8' : 'latin1').replace(/\\/g, '/');
    at += 46 + skip;
    if (name.endsWith('/')) continue;
    if (flags & 1) throw new Error('壓縮檔有密碼，打不開');
    total += size;
    if (total > limits.maxTotal) throw new Error('壓縮檔解開太大了');
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('壓縮檔壞了');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + packed);
    if (data.length !== packed) throw new Error('壓縮檔壞了');
    // a stored file's real size is its packed size; a lying header must not get past the total above
    if (method === 0) { if (packed !== size) throw new Error('壓縮檔壞了'); files.set(name, Buffer.from(data)); }
    else if (method === 8) files.set(name, zlib.inflateRawSync(data, { maxOutputLength: Math.max(size, 1) }));
    else throw new Error(`${name}：不支援這種壓縮方式`);
  }
  return files;
}

function findEnd(buf: Buffer): number {
  // the end record sits in the last 22 bytes + up to 64KB of comment
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  throw new Error('這不是 zip 檔');
}
