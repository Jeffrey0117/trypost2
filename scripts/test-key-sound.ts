import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { hushKeySound, KEY_SOUNDS, kindOf, kindOfInput, nextKeySound, parseKeySound, playKey, slotFor } from '../app/dashboard/key-sound';

// what was saved before there were switches to pick
assert.equal(parseKeySound('on'), 'brown');
assert.equal(parseKeySound(null), 'brown');
assert.equal(parseKeySound('off'), 'off');
assert.equal(parseKeySound('blue'), 'blue');

assert.deepEqual(KEY_SOUNDS.map(nextKeySound), ['red', 'blue', 'off', 'brown']);

for (let last = 0; last <= 8; last++) for (let r = 0; r < 1; r += 0.01) {
  const slot = slotFor('key', last, r);
  assert.ok(slot >= 0 && slot < 8 && slot !== last, `letter slot ${slot} after ${last}`);
}
assert.deepEqual([slotFor('space', 0), slotFor('enter', 0), slotFor('back', 0)], [8, 9, 10]);

// Android sends no real key: the input event decides, so backspace does not sound like a letter
assert.equal(kindOf('Unidentified'), null);
assert.equal(kindOf('Backspace'), 'back');
assert.equal(kindOfInput('deleteContentBackward'), 'back');
assert.equal(kindOfInput('insertText', ' '), 'space');
assert.equal(kindOfInput('insertLineBreak'), 'enter');
assert.equal(kindOfInput('insertCompositionText', 'ㄋ'), 'key');

for (const s of KEY_SOUNDS.filter(k => k !== 'off')) {
  const file = `public/sounds/keys-${s}.wav`;
  assert.ok(existsSync(file), file);
  const wav = readFileSync(file);
  assert.equal(wav.readUInt32LE(40), Math.round(11 * 0.24 * wav.readUInt32LE(28)), `${s} is 11 slots long`);
}
// Slow network: keys hit during the download must not all go off together, nor sound after switching off
async function slowNetwork() {
  let played = 0;
  let engines = 0;
  let hide = () => {};
  let arrive = () => {};
  class FakeAudio {
    state = 'running';
    stopped = -1;
    get currentTime() { return this.stopped >= 0 ? this.stopped : performance.now() / 1000; }
    resume = () => new Promise<void>(() => {}); // a phone that never answers
    close = async () => { this.state = 'closed'; };
    destination = {};
    decodeAudioData = async () => ({});
    createBufferSource = () => ({ playbackRate: { value: 1 }, connect() {}, start: () => { if (this.state === 'running' && this.stopped < 0) played++; } });
  }
  let current: FakeAudio | null = null as FakeAudio | null;
  const real = globalThis.fetch;
  Object.assign(globalThis, {
    window: { AudioContext: function () { engines++; return (current = new FakeAudio()); } },
    document: { hidden: false, addEventListener: (_: string, run: () => void) => { hide = run; } },
    fetch: () => new Promise(done => { arrive = () => done(new Response('x')); }),
  });
  const typed = [playKey('brown'), playKey('brown'), playKey('brown')];
  arrive();
  await Promise.all(typed);
  assert.equal(played, 1, 'one click after the download, not three');

  await playKey('brown');
  await playKey('brown');
  assert.equal(played, 3, 'once loaded every key sounds');

  const red = playKey('red', 'key', 3000);
  await playKey('off');
  arrive();
  await red;
  const blue = playKey('blue', 'key', 3000);
  hushKeySound();
  arrive();
  await blue;
  assert.equal(played, 3, 'silent after switching off or closing');

  // Back from another app (after posting): the engine is dead, whichever switch is picked. It must come back by itself.
  const wait = () => new Promise(done => setTimeout(done, 350));
  const soundsAgain = async (why: string) => {
    await wait();
    await playKey('brown');
    await wait();
    const before = played;
    await playKey('brown');
    await playKey('red');
    assert.equal(played, before + 2, why);
  };
  await playKey('red', 'key', 3000).then(() => {}, () => {});
  if (current) current.state = 'interrupted';
  await soundsAgain('sounds again when resume() never answers');
  if (current) current.stopped = current.currentTime;
  await soundsAgain("sounds again when it says 'running' but its clock stands still");

  const enginesBefore = engines;
  Object.assign(document, { hidden: true });
  hide();
  Object.assign(document, { hidden: false });
  const heard = played;
  await playKey('red');
  assert.equal(played, heard + 1, 'the first key after coming back sounds');
  assert.equal(engines, enginesBefore + 1, 'on a fresh engine');
  globalThis.fetch = real;
}
slowNetwork().then(() => console.log('key sound: ok'), error => { console.error(error); process.exit(1); });
