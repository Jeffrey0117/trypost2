import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { keySound, keySoundLabel } from '../app/dashboard/key-sound';

// How the clicks work is tested in keysound-kit; here: what TryPost picked, and that the recordings match the kit.
assert.equal(keySound.sound, 'brown', 'on by default here');
assert.deepEqual(keySound.names.map(keySoundLabel), ['茶軸', '紅軸', '青軸', '鍵盤聲']);

const saved = new Map([['poopi_key_sound', 'blue']]);
Object.assign(globalThis, { window: {} });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) } });
assert.equal(keySound.sound, 'blue', 'the choice saved before the kit still counts');

const kit = 'node_modules/keysound-kit/sounds';
for (const file of readdirSync(kit).filter(f => f.endsWith('.wav'))) {
  assert.ok(readFileSync(`${kit}/${file}`).equals(readFileSync(`public/sounds/${file}`)), `${file} differs: npx --no-install keysound-kit copy public/sounds`);
}
console.log('key sound: ok');
