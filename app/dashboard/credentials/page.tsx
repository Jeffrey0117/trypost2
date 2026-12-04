'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { InviteLinks } from '../invite-links';

type Platform = 'threads' | 'instagram';
interface Account { id: number; platform: Platform; username: string; expires_at: number | null }

const NAMES: Record<Platform, string> = { threads: 'Threads', instagram: 'Instagram' };
const formatDate = (ms: number) => new Intl.DateTimeFormat('zh-TW', { year: 'numeric', month: 'numeric', day: 'numeric' }).format(new Date(ms));

function oauthMessage(error: string | null, platform: Platform): string {
  if (!error) return '';
  const name = NAMES[platform];
  if (error === 'invalid_state') return '連線逾時或被打斷，再按一次。';
  if (error === 'access_denied' || error === 'user_denied') return `你在 ${name} 那邊按了取消。`;
  return `${name} 回傳錯誤：${error}`;
}

function AccountsContent() {
  const params = useSearchParams();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [configured, setConfigured] = useState<Record<Platform, boolean>>({ threads: true, instagram: true });
  const [error, setError] = useState(oauthMessage(params.get('oauth_error'), params.get('platform') === 'instagram' ? 'instagram' : 'threads'));
  const justConnected = params.get('oauth_success') === '1';

  const load = useCallback(async () => {
    const res = await fetch('/api/accounts');
    if (!res.ok) return;
    const data = await res.json();
    setAccounts([...(data.accounts || [])]);
    setConfigured({ threads: Boolean(data.configured?.threads), instagram: Boolean(data.configured?.instagram) });
  }, []);

  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);

  const remove = async (account: Account) => {
    if (!confirm(`移除 ${NAMES[account.platform]} @${account.username}？這個帳號排程中的貼文會一起取消。`)) return;
    const res = await fetch(`/api/accounts?id=${account.id}`, { method: 'DELETE' });
    if (!res.ok) setError((await res.json().catch(() => ({}))).error || '移除失敗');
    void load();
  };

  if (accounts === null) return <div className="p-6 text-gray-500">載入中…</div>;

  return (
    <div className="p-6">
      <h1>帳號</h1>
      {justConnected && !error && <p className="mb-4 text-sm text-green-700">已連上。</p>}
      {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}

      <section className="bg-white">
        {accounts.length === 0 && <p className="post-row text-sm text-gray-500">還沒有連任何帳號。</p>}
        {accounts.map(account => (
          <div key={account.id} className="post-row flex items-center gap-3">
            <span className="platform-tag">{NAMES[account.platform]}</span>
            <div>
              <p className="text-sm font-semibold">@{account.username}</p>
              <p className="text-xs text-gray-500">
                {account.expires_at ? `授權到 ${formatDate(account.expires_at)}，快到期會自動續` : '授權不會過期'}
              </p>
            </div>
            <button type="button" className="post-link ml-auto text-xs" onClick={() => void remove(account)}>移除</button>
          </div>
        ))}
      </section>

      <div className="mt-4 flex flex-wrap gap-2">
        {configured.threads && <a href="/api/auth/threads/connect" className="inline-block bg-black px-4 py-2 text-sm">新增 Threads 帳號</a>}
        {configured.instagram && <a href="/api/auth/instagram/connect" className="inline-block bg-black px-4 py-2 text-sm">新增 Instagram 帳號</a>}
      </div>
      <div className="mt-6"><p className="mb-2 text-sm font-semibold">新帳號先接受測試邀請（另開視窗，用那個帳號登入）</p><InviteLinks /></div>
      <p className="mt-3 text-xs text-gray-500">會跳到該平台登入。要加第二個帳號，先在同一個瀏覽器把那邊切到另一個帳號再按。Instagram 要是專業帳號（商業或創作者）。</p>
      {!configured.threads && <p className="mt-2 text-sm text-red-700">.env 還沒填 THREADS_APP_ID 和 THREADS_APP_SECRET。</p>}
      {!configured.instagram && <p className="mt-2 text-sm text-red-700">.env 還沒填 INSTAGRAM_APP_ID 和 INSTAGRAM_APP_SECRET，Instagram 先不能連。</p>}
    </div>
  );
}

export default function AccountsPage() {
  return <Suspense fallback={<div className="p-6 text-gray-500">載入中…</div>}><AccountsContent /></Suspense>;
}
