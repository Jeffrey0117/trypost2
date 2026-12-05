'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ExternalLink, Plus } from 'lucide-react';
import { useDashboard, PLATFORM_NAME, type Platform } from '../dashboard-context';
import { ChannelAvatar, PlatformMark } from '../channel-avatar';
import { INVITE_PAGES } from '../invite-links';

// Account hub: one tab per network, one clean row per account (picture, @name, real name, actions), like Instagram's own list.
interface Account { id: number; platform: Platform; username: string; display_name: string; avatar_url: string; expires_at: number | null }

const PLATFORMS: Platform[] = ['threads', 'instagram'];
const CONNECT: Record<Platform, string> = { threads: '/api/auth/threads/connect', instagram: '/api/auth/instagram/connect' };
const isExpired = (ms: number | null) => ms !== null && ms <= Date.now();

function oauthMessage(error: string | null, platform: Platform): string {
  if (!error) return '';
  const name = PLATFORM_NAME[platform];
  if (error === 'invalid_state') return '連線逾時或被打斷，再按一次。';
  if (error === 'access_denied' || error === 'user_denied') return `你在 ${name} 那邊按了取消。`;
  return `${name} 回傳錯誤：${error}`;
}

function AccountsContent() {
  const params = useSearchParams();
  const router = useRouter();
  const { reload, setChannel } = useDashboard();
  const returnedFrom: Platform = params.get('platform') === 'instagram' ? 'instagram' : 'threads';
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [configured, setConfigured] = useState<Record<Platform, boolean>>({ threads: true, instagram: true });
  const [tab, setTab] = useState<Platform>(returnedFrom);
  const [error, setError] = useState(oauthMessage(params.get('oauth_error'), returnedFrom));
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
    if (!confirm(`移除 ${PLATFORM_NAME[account.platform]} @${account.username}？這個帳號排程中的貼文會一起取消。`)) return;
    const res = await fetch(`/api/accounts?id=${account.id}`, { method: 'DELETE' });
    if (!res.ok) setError((await res.json().catch(() => ({}))).error || '移除失敗');
    void load();
    void reload();
  };

  const viewPosts = (account: Account) => { setChannel(account.id); router.push('/dashboard'); };

  if (accounts === null) return <div className="p-6 text-gray-500">載入中…</div>;
  const shown = accounts.filter(a => a.platform === tab);
  const invite = INVITE_PAGES.find(p => p.platform === tab);

  return (
    <div className="p-6">
      <h1>帳號</h1>
      {justConnected && !error && <p className="mb-4 text-sm text-green-700">已連上。</p>}
      {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}

      <div className="accounts-bar">
        <div className="compose-segment" role="tablist" aria-label="平台">
          {PLATFORMS.map(p => (
            <button key={p} type="button" role="tab" aria-selected={tab === p} className={`accounts-tab ${tab === p ? 'is-on' : ''}`} onClick={() => setTab(p)}>
              <PlatformMark platform={p} size={14} />{PLATFORM_NAME[p]}<span>{accounts.filter(a => a.platform === p).length}</span>
            </button>
          ))}
        </div>
        <div className="accounts-bar__right">
          {invite && <a href={invite.href} target="_blank" rel="noopener noreferrer" className="invite-link">接受測試邀請<ExternalLink className="h-3.5 w-3.5" /></a>}
          {configured[tab]
            ? <a href={CONNECT[tab]} className="flex items-center gap-1.5 bg-black px-4 py-2 text-sm"><Plus className="h-4 w-4" />新增 {PLATFORM_NAME[tab]} 帳號</a>
            : <span className="text-sm text-red-700">.env 還沒填 {tab === 'threads' ? 'THREADS' : 'INSTAGRAM'}_APP_ID / SECRET</span>}
        </div>
      </div>

      {shown.length === 0 ? (
        <section className="bg-white p-6 text-sm text-gray-500">
          還沒有 {PLATFORM_NAME[tab]} 帳號。先在 Meta 後台加測試人員、用那個帳號按「接受測試邀請」，再按「新增 {PLATFORM_NAME[tab]} 帳號」。
          {tab === 'instagram' && ' IG 必須是專業帳號（商業或創作者）。'}
        </section>
      ) : (
        <ul className="account-list">
          {shown.map(account => (
            <li key={account.id} className="account-row">
              <button type="button" className="account-row__who" onClick={() => viewPosts(account)} title="看這個帳號的貼文">
                <ChannelAvatar username={account.username} platform={account.platform} size={44} src={account.avatar_url} />
                <span className="min-w-0">
                  <span className="account-row__name">{account.username}</span>
                  <span className="account-row__sub">{isExpired(account.expires_at) ? <em>授權過期，按重新授權</em> : account.display_name || '　'}</span>
                </span>
              </button>
              <a href={CONNECT[account.platform]} className={`account-row__btn ${isExpired(account.expires_at) ? 'is-warn' : ''}`}>重新授權</a>
              <button type="button" className="account-row__btn" onClick={() => void remove(account)}>移除</button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs text-gray-500">要連第二個帳號前，先在同一個瀏覽器把 {PLATFORM_NAME[tab]} 切成那個帳號再按新增。</p>
    </div>
  );
}

export default function AccountsPage() {
  return <Suspense fallback={<div className="p-6 text-gray-500">載入中…</div>}><AccountsContent /></Suspense>;
}
