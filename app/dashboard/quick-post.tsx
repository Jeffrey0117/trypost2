'use client';

import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useDashboard, type Account, type Platform } from './dashboard-context';
import { ChannelAvatar, PlatformMark } from './channel-avatar';

// Phone home: pick Threads / IG / YT, tap an account, write. Remembers the network and the last account used,
// so the next time is one tap. Shown only on narrow screens (CSS); the desktop overview is unchanged.
const PLATFORMS: { id: Platform; label: string }[] = [
  { id: 'threads', label: 'Threads' },
  { id: 'instagram', label: 'IG' },
  { id: 'youtube', label: 'YT' },
  { id: 'dcard', label: 'Dcard' },
];
const TAB_KEY = 'poopi_quick_platform';
const LAST_KEY = 'poopi_quick_last';

export function rememberQuickAccount(account: Account) {
  try {
    localStorage.setItem(TAB_KEY, account.platform);
    localStorage.setItem(LAST_KEY, String(account.id));
  } catch { /* private mode: just don't remember */ }
}

function readStored(): { tab: Platform | null; last: number | null } {
  try {
    const tab = localStorage.getItem(TAB_KEY);
    const last = Number(localStorage.getItem(LAST_KEY));
    return { tab: PLATFORMS.some(p => p.id === tab) ? (tab as Platform) : null, last: Number.isFinite(last) && last > 0 ? last : null };
  } catch { return { tab: null, last: null }; }
}

/** Last-used account first, the rest in their usual order. */
export function orderForQuick(list: Account[], last: number | null): Account[] {
  const top = list.filter(a => a.id === last);
  return [...top, ...list.filter(a => a.id !== last)];
}

export function QuickPost() {
  const { accounts, posts, openComposer } = useDashboard();
  // Safe to read on first render: accounts load in the browser, so the server renders nothing here.
  const [tab, setTab] = useState<Platform | null>(() => readStored().tab);
  const [last, setLast] = useState<number | null>(() => readStored().last);

  if (!accounts?.length) return null;
  const has = (p: Platform) => accounts.some(a => a.platform === p);
  const current: Platform = tab && has(tab) ? tab : (PLATFORMS.find(p => has(p.id))?.id ?? 'threads');
  const list = orderForQuick(accounts.filter(a => a.platform === current), last);
  const pending = (id: number) => posts.filter(p => p.status === 'scheduled' && p.account_id === id).length;

  const pick = (p: Platform) => {
    setTab(p);
    try { localStorage.setItem(TAB_KEY, p); } catch { /* ignore */ }
  };
  const write = (a: Account) => {
    rememberQuickAccount(a);
    setLast(a.id);
    openComposer(null, [a.id], { quick: true });
  };

  return (
    <section className="quick" aria-label="快速發文">
      <div className="quick__tabs" role="tablist" aria-label="平台">
        {PLATFORMS.filter(p => has(p.id)).map(p => (
          <button key={p.id} type="button" role="tab" aria-selected={current === p.id} className={current === p.id ? 'is-on' : ''} onClick={() => pick(p.id)}>
            <PlatformMark platform={p.id} size={16} />{p.label}
          </button>
        ))}
      </div>
      <ul className="quick__list">
        {list.map(a => (
          <li key={a.id}>
            <button type="button" className="quick__acct" onClick={() => write(a)}>
              <ChannelAvatar username={a.username} platform={a.platform} size={44} src={a.avatar_url} />
              <span className="quick__who"><b>@{a.username}</b>{a.id === last ? <small>上次用的</small> : pending(a.id) > 0 ? <small>{pending(a.id)} 篇排程中</small> : null}</span>
              <ChevronRight className="h-5 w-5 quick__go" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
