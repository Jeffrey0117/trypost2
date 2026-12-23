// Keyboard clicks for the phone writing screen, from keysound-kit (one for the whole dashboard).
// public/sounds is the kit's recordings: after upgrading it, `npx --no-install keysound-kit copy public/sounds`.
import { createKeySound } from 'keysound-kit';

export const keySound = createKeySound({ sound: 'brown', storageKey: 'poopi_key_sound' });
export type KeySoundName = typeof keySound.sound;
export const keySoundLabel = (name: KeySoundName) => keySound.labelOf(name) || '鍵盤聲';
