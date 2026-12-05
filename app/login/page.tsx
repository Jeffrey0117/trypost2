'use client';

import { BrandMark } from '../dashboard/brand-mark';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Script from 'next/script';
import { Loader2 } from 'lucide-react';
import { exchangeSession, LETMEUSE_SDK_URL, waitForLetMeUse } from '@/lib/letmeuse-client';

const APP_ID = process.env.NEXT_PUBLIC_LETMEUSE_APP_ID;

export default function LoginPage() {
  const router = useRouter();
  const [state, setState] = useState<'checking' | 'idle' | 'signing-in' | 'error'>('checking');

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    void waitForLetMeUse().then(async sdk => {
      if (cancelled) return;
      if (!sdk) { setState('error'); return; }
      const enter = async () => {
        setState('signing-in');
        if (await exchangeSession(sdk)) router.replace('/dashboard');
        else setState('idle');
      };
      // Coming from "登出": end the LetMeUse session too, otherwise this page would sign straight back in.
      if (new URLSearchParams(window.location.search).has('logout') && sdk.user) sdk.logout();
      unsubscribe = sdk.onAuthChange(user => { if (user) void enter(); });
      if (sdk.user) await enter(); else setState('idle');
    });
    return () => { cancelled = true; unsubscribe?.(); };
  }, [router]);

  return (
    <main className="brutal-login flex items-center justify-center">
      <Script src={LETMEUSE_SDK_URL} data-app-id={APP_ID} data-style="minimal" data-theme="light" data-accent="#1c1c1e" data-locale="zh" data-mode="modal" strategy="afterInteractive" />
      <section className="brutal-login__panel w-full max-w-sm p-8">
        <BrandMark size={40} />
        <h1 className="brutal-login__title text-xl">PooPi 撲比發文</h1>
        <div className="mt-6">
          {state === 'error' ? (
            <p role="alert" className="text-sm text-red-700">登入服務載入失敗，重新整理再試一次。</p>
          ) : (
            <button type="submit" disabled={state !== 'idle'} onClick={() => window.letmeuse?.login()} className="flex w-full items-center justify-center gap-2 py-2.5">
              {state !== 'idle' && <Loader2 className="h-4 w-4 animate-spin" />}{state === 'idle' ? '登入' : '登入中…'}
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
