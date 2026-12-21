'use client';

import { useEffect } from 'react';

// After a deploy the open page keeps running the old code. Check every minute and whenever the tab comes back;
// when the server runs a newer build, reload. Never while the writing window is open (nothing typed gets lost).
const MINE = process.env.NEXT_PUBLIC_BUILD_STAMP ?? '';
const EVERY_MS = 60_000;

async function serverBuild(): Promise<string> {
  try {
    const res = await fetch('/api/version', { cache: 'no-store' });
    if (!res.ok) return '';
    const data = (await res.json()) as { build?: unknown };
    return typeof data.build === 'string' ? data.build : '';
  } catch {
    return '';
  }
}

// Anything typed on the page (writing window, an auto-reply rule, a card) holds the reload until it is gone.
function somethingTyped(): boolean {
  if (document.querySelector('.composer')) return true;
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input:not([type]), input[type="text"], input[type="url"], input[type="search"]');
  return [...fields].some(f => f.value.trim() !== '') || !!document.querySelector('[contenteditable="true"]');
}

export function AutoReload() {
  useEffect(() => {
    if (!MINE) return;
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== 'visible' || somethingTyped()) return;
      busy = true;
      const latest = await serverBuild();
      busy = false;
      if (latest && latest !== MINE && !somethingTyped()) window.location.reload();
    };
    const timer = setInterval(check, EVERY_MS);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, []);
  return null;
}
