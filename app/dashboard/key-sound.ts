// Keyboard clicks for the phone writing screen: real switch recordings (public/sounds, see CREDITS.txt).
// Each file is 11 slots of SLOT seconds: 8 letters, space, enter, backspace. Made by scripts/build-key-sounds.mjs.
const STORE_KEY = 'poopi_key_sound';
const SLOT = 0.24;
const LETTERS = 8;
const SPECIAL = { space: 8, enter: 9, back: 10 } as const;

export type KeyKind = 'key' | 'space' | 'enter' | 'back';
export type Switch = 'brown' | 'red' | 'blue';
export type KeySound = Switch | 'off';

/** Order the toolbar button goes through. */
export const KEY_SOUNDS: readonly KeySound[] = ['brown', 'red', 'blue', 'off'];
export const KEY_SOUND_NAME: Record<KeySound, string> = { brown: '茶軸', red: '紅軸', blue: '青軸', off: '鍵盤聲' };

/** 'on' (saved before there were switches to pick) and anything unknown = the default, brown. */
export function parseKeySound(saved: string | null): KeySound {
  return KEY_SOUNDS.find(s => s === saved) ?? 'brown';
}
export function nextKeySound(now: KeySound): KeySound {
  return KEY_SOUNDS[(KEY_SOUNDS.indexOf(now) + 1) % KEY_SOUNDS.length];
}
export function savedKeySound(): KeySound {
  try { return parseKeySound(localStorage.getItem(STORE_KEY)); } catch { return 'brown'; }
}
export function saveKeySound(sound: KeySound): void {
  try { localStorage.setItem(STORE_KEY, sound); } catch { /* private mode */ }
}

let ctx: AudioContext | null = null;
let watching = false;
let lastSeen: { time: number; at: number } | null = null;
const STUCK_MS = 300;
const packs = new Map<Switch, Promise<AudioBuffer | null>>();

/** Throw the audio engine away; the next key or tap starts a fresh one. Recordings stay loaded. */
function dropAudio(): void {
  const old = ctx;
  ctx = null;
  lastSeen = null;
  old?.close().catch(() => { /* already gone */ });
}

// Phones stop the engine when you switch to another app, and it may never come back: resume() hangs, or it
// says 'running' and stays silent. So leaving the page drops it, and one whose clock stands still is replaced.
function dropIfStuck(): void {
  const now = performance.now();
  if (ctx && lastSeen && now - lastSeen.at < STUCK_MS) return;
  if (ctx && lastSeen && (ctx.state !== 'running' || ctx.currentTime <= lastSeen.time)) dropAudio();
  lastSeen = ctx && { time: ctx.currentTime, at: now };
}

function watchLeaving(): void {
  if (watching || typeof document === 'undefined') return;
  watching = true;
  document.addEventListener('visibilitychange', () => { if (document.hidden) { hushKeySound(); dropAudio(); } });
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    watchLeaving();
  }
  // iPhone also uses 'interrupted' (after a call), so anything but running gets a resume
  if (ctx.state !== 'running') ctx.resume().catch(() => { /* not from a tap yet; the next key tries again */ });
  return ctx;
}

async function fetchPack(ac: AudioContext, name: Switch): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(`/sounds/keys-${name}.wav`);
    if (!res.ok) throw new Error(String(res.status));
    return await ac.decodeAudioData(await res.arrayBuffer());
  } catch {
    packs.delete(name); // offline or a bad answer: stay silent, try again on the next key
    return null;
  }
}

/** Fetch the recording and wake the audio up. Call early, and again from a tap so phones allow sound. */
export function loadKeySound(sound: KeySound): Promise<AudioBuffer | null> {
  const ac = sound === 'off' ? null : audio();
  if (!ac || sound === 'off') return Promise.resolve(null);
  const known = packs.get(sound);
  if (known) return known;
  const loading = fetchPack(ac, sound);
  packs.set(sound, loading);
  return loading;
}

/** Which slot to play. Letters never repeat the same recording twice in a row. */
export function slotFor(kind: KeyKind, last: number, random = Math.random()): number {
  if (kind !== 'key') return SPECIAL[kind];
  const pick = Math.floor(random * (LETTERS - 1));
  return last < LETTERS && pick >= last ? pick + 1 : pick;
}

let lastSlot = LETTERS;
let newest = 0;
/** Drop clicks still waiting for a download (sound turned off, screen closed). */
export function hushKeySound(): void { newest++; }

/** maxWait: how late (ms) the click may still come when the recording has to download first. */
export async function playKey(sound: KeySound, kind: KeyKind = 'key', maxWait = 400): Promise<void> {
  const mine = ++newest;
  const asked = performance.now();
  dropIfStuck();
  const buffer = await loadKeySound(sound);
  const ac = ctx;
  // keys hit during the download all wake up together: only the newest one sounds, and not if it is too late
  if (!buffer || !ac || mine !== newest || performance.now() - asked > maxWait) return;
  const slot = slotFor(kind, lastSlot);
  if (kind === 'key') lastSlot = slot;
  const src = ac.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = 0.97 + Math.random() * 0.06;
  src.connect(ac.destination);
  src.start(0, slot * SLOT, SLOT);
}

/** null = the phone keyboard did not say which key; the input event that follows knows. */
export function kindOf(key: string): KeyKind | null {
  if (key === 'Unidentified' || key === 'Process') return null;
  if (key === ' ') return 'space';
  if (key === 'Enter') return 'enter';
  if (key === 'Backspace') return 'back';
  return 'key';
}
export function kindOfInput(inputType = '', data: string | null = null): KeyKind {
  if (inputType.startsWith('delete')) return 'back';
  if (inputType === 'insertLineBreak' || inputType === 'insertParagraph') return 'enter';
  return data === ' ' ? 'space' : 'key';
}
