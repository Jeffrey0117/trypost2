'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ExternalLink, Plus } from 'lucide-react';
import { useDashboard, PLATFORM_NAME, type Platform } from '../dashboard-context';
import { ChannelAvatar, PlatformMark } from '../channel-avatar';
import { INVITE_PAGES } from '../invite-links';
import { askConfirm } from '../confirm-dialog';
import { ScriptAccounts } from './script-accounts';

// Account hub: one tab per network, one clean row per account (picture, @name, real name, actions), like Instagram's own list.
interface Account { id: number; platform: Platform; username: string; display_name: string; avatar_url: string; expires_at: number | null; stats_error?: string }

type ApiPlatform = Exclude<Platform, 'dcard'>;
const PLATFORMS: Platform[] = ['threads', 'instagram', 'youtube', 'dcard'];
const META_APPS = 'https://developers.facebook.com/apps/';
const CONNECT: Record<ApiPlatform, string> = { threads: '/api/auth/threads/connect', instagram: '/api/auth/instagram/connect', youtube: '/api/auth/youtube/connect' };
const GOOGLE_CONSENT = 'https://console.cloud.google.com/auth/audience';
const ENV_NAME: Record<ApiPlatform, string> = { threads: 'THREADS_APP_ID / SECRET', instagram: 'INSTAGRAM_APP_ID / SECRET', youtube: 'GOOGLE_CLIENT_ID / SECRET' };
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
  const { reload, setChannel } = useDashboard();
  const returnedFrom: Platform = (PLATFORMS as string[]).includes(params.get('platform') || '') ? params.get('platform') as Platform : 'threads';
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [configured, setConfigured] = useState<Record<ApiPlatform, boolean>>({ threads: true, instagram: true, youtube: true });
  const [tab, setTab] = useState<Platform>(returnedFrom);
  const [error, setError] = useState(oauthMessage(params.get('oauth_error'), returnedFrom));
  const justConnected = params.get('oauth_success') === '1';

  const load = useCallback(async () => {
    const res = await fetch('/api/accounts');
    if (!res.ok) return;
    const data = await res.json();
    setAccounts([...(data.accounts || [])]);
    setConfigured({ threads: Boolean(data.configured?.threads), instagram: Boolean(data.configured?.instagram), youtube: Boolean(data.configured?.youtube) });
  }, []);

  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);

  const remove = async (account: Account) => {
    if (!await askConfirm('這個帳號排程中的貼文會一起取消。', { title: `移除 ${PLATFORM_NAME[account.platform]} @${account.username}？`, ok: '移除', danger: true })) return;
    const res = await fetch(`/api/accounts?id=${account.id}`, { method: 'DELETE' });
    if (!res.ok) setError((await res.json().catch(() => ({}))).error || '移除失敗');
    void load();
    void reload();
  };

  const viewPosts = (account: Account) => setChannel(account.id);

  if (accounts === null) return <div className="p-6 text-gray-500">載入中…</div>;
  const shown = accounts.filter(a => a.platform === tab);
  const invite = INVITE_PAGES.find(p => p.platform === tab);

  return (
    <div className="p-6">
      <h1>帳號管理</h1>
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
      </div>

      <div className="accounts-layout">
        <div className="min-w-0">
      {shown.length === 0 ? (
        <section className="bg-white p-6 text-sm text-gray-500">
          還沒有 {PLATFORM_NAME[tab]} 帳號。照下面三步加。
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
                  <span className="account-row__sub">{isExpired(account.expires_at) ? <em>授權過期，按重新授權</em> : account.stats_error ? <em>要重新授權才看得到成效</em> : account.display_name || (account.platform === 'dcard' ? '瀏覽器腳本發文' : '　')}</span>
                </span>
              </button>
              {account.platform !== 'dcard' && <a href={CONNECT[account.platform]} className={`account-row__btn ${isExpired(account.expires_at) || account.stats_error ? 'is-warn' : ''}`}>重新授權</a>}
              <button type="button" className="account-row__btn" onClick={() => void remove(account)}>移除</button>
            </li>
          ))}
        </ul>
      )}
        </div>
      {tab === 'dcard' ? <ScriptAccounts accountCount={accounts.length} onChanged={() => { void load(); void reload(); }} /> : <section className="account-steps">
        <h2>新增 {PLATFORM_NAME[tab]} 帳號</h2>
        {tab === 'youtube' ? (
        <ol>
          <li>
            <span className="account-steps__n">1</span>
            <span className="account-steps__text">在 Google Cloud 把應用程式發布成正式版<small>Google Auth Platform → 目標對象 → 發布應用程式。停在「測試」的話，授權 7 天就失效</small></span>
            <a href={GOOGLE_CONSENT} target="_blank" rel="noopener noreferrer" className="invite-link">Google Cloud<ExternalLink className="h-3.5 w-3.5" /></a>
          </li>
          <li>
            <span className="account-steps__n">2</span>
            <span className="account-steps__text">連結頻道<small>選那個 Gmail → 看到「Google 尚未驗證這個應用程式」按 繼續 → 全部允許，回來就出現在上面</small></span>
            {configured.youtube
              ? <a href={CONNECT.youtube} className="flex items-center gap-1.5 bg-black px-4 py-2 text-sm"><Plus className="h-4 w-4" />新增頻道</a>
              : <span className="text-sm text-red-700">.env 還沒填 {ENV_NAME.youtube}</span>}
          </li>
        </ol>
        ) : (
        <ol>
          <li>
            <span className="account-steps__n">1</span>
            <span className="account-steps__text">在 Meta 後台加測試人員<small>你的 App → 應用程式角色 → 角色 → 新增人員 → {tab === 'threads' ? 'Threads' : 'Instagram'} 測試人員，打那個帳號的名字</small></span>
            <a href={META_APPS} target="_blank" rel="noopener noreferrer" className="invite-link">Meta 後台<ExternalLink className="h-3.5 w-3.5" /></a>
          </li>
          <li>
            <span className="account-steps__n">2</span>
            <span className="account-steps__text">用登入那個帳號的瀏覽器，接受邀請<small>點右邊，在打開的頁面按「接受」</small></span>
            {invite && <a href={invite.href} target="_blank" rel="noopener noreferrer" className="invite-link">接受測試邀請<ExternalLink className="h-3.5 w-3.5" /></a>}
          </li>
          <li>
            <span className="account-steps__n">3</span>
            <span className="account-steps__text">同一個瀏覽器，確認新增<small>會跳去 {PLATFORM_NAME[tab]} 按允許，回來就出現在上面</small></span>
            {configured[tab]
              ? <a href={CONNECT[tab]} className="flex items-center gap-1.5 bg-black px-4 py-2 text-sm"><Plus className="h-4 w-4" />新增帳號</a>
              : <span className="text-sm text-red-700">.env 還沒填 {ENV_NAME[tab]}</span>}
          </li>
        </ol>
        )}
      </section>}
      </div>
    </div>
  );
}

export default function AccountsPage() {
  return <Suspense fallback={<div className="p-6 text-gray-500">載入中…</div>}><AccountsContent /></Suspense>;
}
