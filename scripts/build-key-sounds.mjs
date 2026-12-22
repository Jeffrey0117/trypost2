// Cuts the phone writing screen's key clicks out of the Mechvibes recordings (CC BY 4.0).
// Usage: node scripts/build-key-sounds.mjs <mechvibes checkout>   (needs ffmpeg)
// One WAV per switch: 11 slots of SLOT seconds each — 8 letters, then space, enter, backspace.
// WAV, not mp3/ogg: exact cut points, and every phone can decode it.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RATE = 32000, SLOT = 0.24, TARGET_RMS = 0.055, MAX_PEAK = 0.9, KNEE = 0.5;
// Quiet switches (brown) are one sharp spike and little else: round the spike off so the rest can come up.
const limit = v => { const a = Math.abs(v); return a <= KNEE ? v : Math.sign(v) * (KNEE + (MAX_PEAK - KNEE) * Math.tanh((a - KNEE) / (MAX_PEAK - KNEE))); };
const KEYS = ['KeyA', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Space', 'Enter', 'Backspace'];
const PACKS = { blue: 'cherrymx-blue-pbt', red: 'cherrymx-red-abs', brown: 'cherrymx-brown-pbt' };

const src = process.argv[2];
if (!src) { console.error('usage: node scripts/build-key-sounds.mjs <mechvibes checkout>'); process.exit(1); }
const outDir = join(import.meta.dirname, '..', 'public', 'sounds');
mkdirSync(outDir, { recursive: true });

for (const [name, pack] of Object.entries(PACKS)) {
  const dir = join(src, 'soundpacks', 'keyboard', pack);
  const { definitions } = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'));
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', join(dir, 'sound.ogg'), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  const pcm = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const slot = Math.round(SLOT * RATE);
  const out = new Float32Array(slot * KEYS.length);

  KEYS.forEach((key, i) => {
    const [[down], [, up]] = definitions[key].timing; // press and release together: phones only tell us "a letter arrived"
    const cut = pcm.slice(Math.round(down / 1000 * RATE), Math.round(up / 1000 * RATE));
    const peak = cut.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const onset = Math.max(0, cut.findIndex(v => Math.abs(v) > peak * 0.08) - Math.round(0.001 * RATE));
    const body = cut.subarray(onset, onset + slot);
    const rms = Math.sqrt(body.reduce((s, v) => s + v * v, 0) / slot);
    const gain = Math.min(TARGET_RMS / rms, 2.5 * MAX_PEAK / peak);
    const fade = Math.round(0.012 * RATE);
    body.forEach((v, n) => { out[i * slot + n] = limit(v * gain) * Math.min(1, (body.length - n) / fade); });
  });

  const wav = Buffer.alloc(44 + out.length * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + out.length * 2, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(out.length * 2, 40);
  out.forEach((v, n) => wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + n * 2));
  writeFileSync(join(outDir, `keys-${name}.wav`), wav);

  const stats = KEYS.map((_, i) => { const p = out.subarray(i * slot, (i + 1) * slot); return [Math.max(...p.map(Math.abs)).toFixed(2), Math.sqrt(p.reduce((s, v) => s + v * v, 0) / slot).toFixed(3)].join('/'); });
  console.log(`${name}: ${(wav.length / 1024).toFixed(0)} KB  peak/rms ${stats.join(' ')}`);
}
