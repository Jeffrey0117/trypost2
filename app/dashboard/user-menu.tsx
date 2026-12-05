'use client';

import { useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import { LogOut, UserRound } from 'lucide-react';
import { LETMEUSE_SDK_URL, waitForLetMeUse, type LetMeUseUser } from '@/lib/letmeuse-client';
import { PushToggle } from './push-toggle';

// Bottom-left: who is signed in (picture, name, email). Click → 帳號設定 (LetMeUse profile), 通知, 登出.
// Name and picture come from the LetMeUse SDK — display only, nothing is decided from them.
const APP_ID = process.env.NEXT_PUBLIC_LETMEUSE_APP_ID;
/* eslint-disable @next/next/no-img-element -- avatar comes from LetMeUse, any host */

export function UserMenu({ onLogout }: { onLogout: () => void }) {
  const [user, setUser] = useState<LetMeUseUser>(null);
  const [open, setOpen] = useState(false);
  const [canProfile, setCanProfile] = useState(false);
  const [theme, setThemeState] = useState<'light' | 'dark'>('light');
  useEffect(() => { const t = setTimeout(() => setThemeState(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'), 0); return () => clearTimeout(t); }, []);
  const setTheme = (next: 'light' | 'dark') => {
    setThemeState(next);
    if (next === 'dark') document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
    try { localStorage.setItem('tp2-theme', next); } catch { /* private mode */ }
  };
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    let off: (() => void) | undefined;
    void waitForLetMeUse().then(sdk => {
      if (!alive || !sdk) return;
      setUser(sdk.user ? { ...sdk.user } : null);
      setCanProfile(typeof sdk.openProfile === 'function');
      off = sdk.onAuthChange(u => setUser(u ? { ...u } : null));
    });
    return () => { alive = false; off?.(); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const name = user?.displayName || user?.name || user?.email?.split('@')[0] || '我的帳號';
  const avatar = user?.avatar
    ? <img src={user.avatar} alt="" className="user-menu__pic" referrerPolicy="no-referrer" />
    : <span className="user-menu__pic user-menu__pic--none">{name.slice(0, 1).toUpperCase()}</span>;

  return (
    <div className="user-menu" ref={box}>
      {APP_ID && <Script src={LETMEUSE_SDK_URL} data-app-id={APP_ID} data-style="minimal" data-theme="light" data-accent="#1c1c1e" data-locale="zh" data-mode="modal" strategy="afterInteractive" />}
      {open && (
        <div className="user-menu__pop" role="menu">
          <div className="user-menu__who">{avatar}<div><b>{name}</b>{user?.email && <small>{user.email}</small>}</div></div>
          <div className="user-menu__items">
            {canProfile && (
              <button type="button" role="menuitem" onClick={() => { setOpen(false); window.letmeuse?.openProfile?.(); }}><UserRound className="h-4 w-4" />帳號設定</button>
            )}
            <PushToggle />
          </div>
          <div className="user-menu__theme">
            <span>外觀</span>
            <div role="group" aria-label="外觀">
              <button type="button" className={theme === 'dark' ? 'is-on' : ''} onClick={() => setTheme('dark')}>深色</button>
              <button type="button" className={theme === 'light' ? 'is-on' : ''} onClick={() => setTheme('light')}>淺色</button>
            </div>
          </div>
          <button type="button" role="menuitem" className="user-menu__out" onClick={onLogout}><LogOut className="h-4 w-4" />登出</button>
        </div>
      )}
      <button type="button" className="user-menu__chip" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        {avatar}<span>{name}</span>
      </button>
    </div>
  );
}
