'use client';

// Browser side of the LetMeUse SDK. `ready` and `user` are properties, not methods.
export type LetMeUseUser = { id: string; email?: string; displayName?: string; name?: string; avatar?: string } | null;
interface LetMeUseSdk {
  ready: boolean;
  user: LetMeUseUser;
  login(): void;
  logout(): void;
  openProfile?(): void;
  getToken(): string | null;
  onAuthChange(cb: (user: LetMeUseUser) => void): () => void;
}

declare global {
  interface Window { letmeuse?: LetMeUseSdk }
}

export const LETMEUSE_SDK_URL = 'https://letmeuse.isnowfriend.com/letmeuse.js';

/** Resolves once the SDK has finished its startup refresh, or null after the timeout. */
export function waitForLetMeUse(timeoutMs = 8000): Promise<LetMeUseSdk | null> {
  return new Promise(resolve => {
    const started = Date.now();
    const check = () => {
      const sdk = window.letmeuse;
      if (sdk?.ready) return resolve(sdk);
      if (Date.now() - started > timeoutMs) return resolve(null);
      setTimeout(check, 100);
    };
    check();
  });
}

/** Trades the LetMeUse token for this app's session cookie. */
export async function exchangeSession(sdk: LetMeUseSdk): Promise<boolean> {
  const token = sdk.getToken();
  if (!token) return false;
  const res = await fetch('/api/auth', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' });
  return res.ok;
}
