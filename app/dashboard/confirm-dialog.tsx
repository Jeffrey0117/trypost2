'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

// The app's own confirm window, instead of the browser's. Call askConfirm(...) anywhere; <ConfirmHost/> (mounted once in
// the dashboard layout) shows it. Enter = yes, Esc or clicking outside = no.
interface Ask { message: string; title?: string; ok?: string; danger?: boolean }
interface Pending extends Ask { resolve: (yes: boolean) => void }

let show: ((ask: Pending) => void) | null = null;

export function askConfirm(message: string, options: Omit<Ask, 'message'> = {}): Promise<boolean> {
  return new Promise(resolve => {
    if (!show) { resolve(window.confirm(message)); return; }
    show({ message, ...options, resolve });
  });
}

export function ConfirmHost() {
  const [ask, setAsk] = useState<Pending | null>(null);
  const okButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    show = next => setAsk(current => { current?.resolve(false); return next; });
    return () => { show = null; };
  }, []);

  const answer = (yes: boolean) => {
    ask?.resolve(yes);
    setAsk(null);
  };

  useEffect(() => {
    if (!ask) return;
    okButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); answer(false); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  });

  if (!ask) return null;
  return (
    <div className="cross-overlay confirm-overlay" role="alertdialog" aria-modal="true" aria-label={ask.title || '確認'} onClick={e => { if (e.target === e.currentTarget) answer(false); }}>
      <div className="cross-box confirm-box">
        <header><h2>{ask.title || '確定嗎？'}</h2><button type="button" aria-label="關閉" onClick={() => answer(false)}><X className="h-4 w-4" /></button></header>
        <p className="confirm-box__msg">{ask.message}</p>
        <footer>
          <button type="button" className="cross-cancel" onClick={() => answer(false)}>取消</button>
          <button ref={okButton} type="button" className={`cross-go${ask.danger ? ' confirm-box__danger' : ''}`} onClick={() => answer(true)}>{ask.ok || '確定'}</button>
        </footer>
      </div>
    </div>
  );
}
