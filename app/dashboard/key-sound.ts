// Mechanical keyboard clicks for the phone writing screen, made on the spot with Web Audio (no sound files).
// A short noise burst through a band-pass filter = the click; a low thump under it = the key bottoming out.
const STORE_KEY = 'poopi_key_sound';
export type KeyKind = 'key' | 'space' | 'enter' | 'back';

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

export function keySoundOn(): boolean {
  try { return localStorage.getItem(STORE_KEY) !== 'off'; } catch { return true; }
}
export function setKeySound(on: boolean): void {
  try { localStorage.setItem(STORE_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** Call from a tap so phones allow sound later. */
export function unlockKeySound(): void { audio(); }

const SHAPE: Record<KeyKind, { freq: number; thump: number; gain: number; len: number }> = {
  key: { freq: 3800, thump: 180, gain: 0.5, len: 0.035 },
  space: { freq: 2200, thump: 120, gain: 0.6, len: 0.05 },
  enter: { freq: 2600, thump: 140, gain: 0.65, len: 0.05 },
  back: { freq: 3200, thump: 160, gain: 0.45, len: 0.03 },
};

export function playKey(kind: KeyKind = 'key'): void {
  const ac = audio();
  if (!ac || !noise) return;
  const s = SHAPE[kind];
  const t = ac.currentTime;
  const wobble = 0.9 + Math.random() * 0.2;

  const src = ac.createBufferSource();
  src.buffer = noise;
  const band = ac.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = s.freq * wobble;
  band.Q.value = 1.2;
  const click = ac.createGain();
  click.gain.setValueAtTime(s.gain, t);
  click.gain.exponentialRampToValueAtTime(0.001, t + s.len);
  src.connect(band).connect(click).connect(ac.destination);
  src.start(t);
  src.stop(t + s.len);

  const osc = ac.createOscillator();
  osc.frequency.setValueAtTime(s.thump * wobble, t);
  osc.frequency.exponentialRampToValueAtTime(60, t + 0.04);
  const body = ac.createGain();
  body.gain.setValueAtTime(s.gain * 0.5, t);
  body.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
  osc.connect(body).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 0.05);
}

export function kindOf(key: string): KeyKind {
  if (key === ' ') return 'space';
  if (key === 'Enter') return 'enter';
  if (key === 'Backspace') return 'back';
  return 'key';
}
