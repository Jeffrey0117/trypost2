'use client';

import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';

// Turn browser notifications on/off for this browser (post failed, auto-reply needs re-authorising).
type State = 'unsupported' | 'off' | 'on' | 'blocked' | 'busy';

const toKey = (base64: string) => {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
};

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.register('/sw.js');
  return reg.pushManager.getSubscription();
}

export function PushToggle() {
  const [state, setState] = useState<State>('busy');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supported()) { const t = setTimeout(() => setState('unsupported'), 0); return () => clearTimeout(t); }
    void (async () => {
      if (Notification.permission === 'denied') { setState('blocked'); return; }
      const sub = await currentSubscription().catch(() => null);
      if (!sub) { setState('off'); return; }
      const res = await fetch(`/api/push?endpoint=${encodeURIComponent(sub.endpoint)}`).then(r => r.json()).catch(() => ({}));
      setState(res.subscribed ? 'on' : 'off');
    })();
  }, []);

  const turnOn = async () => {
    setState('busy');
    setError('');
    try {
      if (await Notification.requestPermission() !== 'granted') { setState('blocked'); return; }
      const { publicKey } = await fetch('/api/push').then(r => r.json());
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) });
      const res = await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON() }) });
      setState(res.ok ? 'on' : 'off');
      if (!res.ok) setError('開不起來，再試一次');
    } catch {
      setState('off');
      setError('開不起來，再試一次');
    }
  };

  const turnOff = async () => {
    setState('busy');
    const sub = await currentSubscription().catch(() => null);
    if (sub) {
      await fetch('/api/push', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe().catch(() => undefined);
    }
    setState('off');
  };

  if (state === 'unsupported') return null;
  const label = state === 'on' ? '通知已開' : state === 'blocked' ? '通知被瀏覽器擋了' : '開啟通知';
  return (
    <>
      <button type="button" className="brutal-logout" disabled={state === 'busy' || state === 'blocked'} onClick={() => void (state === 'on' ? turnOff() : turnOn())}
        title={state === 'on' ? '點一下關掉這個瀏覽器的通知' : state === 'blocked' ? '到瀏覽器網址列左邊的設定，允許通知' : '發文失敗、自動回覆要重新授權時通知你'}>
        {state === 'on' ? <Bell className="h-4 w-4" strokeWidth={2} /> : <BellOff className="h-4 w-4" strokeWidth={2} />}{label}
      </button>
      {error && <p className="px-3 text-xs text-red-700">{error}</p>}
    </>
  );
}
