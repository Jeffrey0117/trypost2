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

export function AutoReload() {
  useEffect(() => {
    if (!MINE) return;
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== 'visible' || document.querySelector('.composer')) return;
      busy = true;
      const latest = await serverBuild();
      busy = false;
      if (latest && latest !== MINE && !document.querySelector('.composer')) window.location.reload();
    };
    const timer = setInterval(check, EVERY_MS);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, []);
  return null;
}
