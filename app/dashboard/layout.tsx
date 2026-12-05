'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BookOpen, LayoutDashboard, History, LogOut, MessageCircleReply, Plus, Users, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { DashboardProvider, PLATFORM_NAME, useDashboard, type Platform } from './dashboard-context';
import { ChannelAvatar, PlatformMark } from './channel-avatar';
import { ComposerDialog } from './composer-dialog';
import { BrandMark } from './brand-mark';
import { PushToggle } from './push-toggle';
import { SendProgress } from './send-progress';

// TryPost layout: big "new post" button, the posts view, then every connected channel (click to filter, + to connect).
// The upstream AI-pipeline pages still exist by URL but are off and hidden.
type SettingsState = { kill_switch?: string; isAdmin?: boolean };

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<SettingsState>({});
  const noop = useCallback(() => undefined, []);
  const router = useRouter();

  useEffect(() => {
    void (async () => {
      const me = await fetch('/api/auth').catch(() => null);
      if (!me || me.status === 401) { router.replace('/login'); return; }
      const { role } = await me.json();
      if (role !== 'admin') return;
      // The emergency stop is global (it pauses everyone's posts), so only the operator sees it.
      const data = await fetch('/api/settings').then(r => r.json()).catch(() => ({}));
      setSettings({ ...(data.settings || {}), isAdmin: true });
    })();
  }, [router]);

  return (
    <I18nProvider locale="id" onLocaleChange={noop}>
      <DashboardProvider>
        <DashboardShell settings={settings}>{children}</DashboardShell>
        <ComposerDialog />
        <SendProgress />
      </DashboardProvider>
    </I18nProvider>
  );
}

function DashboardShell({ children, settings }: { children: React.ReactNode; settings: SettingsState }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const { accounts, posts, channel, setChannel, openComposer, view, setView } = useDashboard();
  const [killSwitchOverride, setKillSwitchOverride] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(false);
  const killSwitch = killSwitchOverride ?? settings.kill_switch === 'true';

  const toggleKillSwitch = async () => {
    setLoading(true);
    const res = await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'scheduler_toggle' }) });
    const data = await res.json();
    setKillSwitchOverride(data.kill_switch === true || data.kill_switch === 'true');
    setLoading(false);
  };

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    router.push('/login?logout=1');
  };

  const pending = (accountId?: number) => posts.filter(p => p.status === 'scheduled' && (accountId === undefined || p.account_id === accountId)).length;
  const pickChannel = (id: number | null) => {
    setChannel(id);
    if (pathname !== '/dashboard') router.push('/dashboard');
  };
  const goPosts = (next: 'calendar' | 'list') => { setView(next); pickChannel(null); };
  const onPosts = pathname === '/dashboard';
  // Show one network at a time; follow the selected channel's network.
  const [tabChoice, setTab] = useState<Platform>('threads');
  const tab = accounts?.find(a => a.id === channel)?.platform ?? tabChoice;

  return (
    <div className="brutal-app flex min-h-[100dvh] overflow-hidden">
      <aside className="brutal-sidebar flex shrink-0 flex-col">
        <div className="px-5 pb-3 pt-5">
          <Link href="/dashboard" onClick={() => setChannel(null)} className="brutal-brand"><BrandMark size={28} /><span className="brutal-brand__name">{t.appName}</span></Link>
        </div>
        <div className="sidebar-actions px-3 pb-3">
          <button type="button" className="sidebar-new" onClick={() => openComposer()} disabled={!accounts?.length}><Plus className="h-5 w-5" />發布貼文</button>
          <Link href="/dashboard/auto-reply" className="sidebar-new sidebar-new--alt"><Zap className="h-5 w-5" />自動回覆</Link>
        </div>
        <nav className="px-3" aria-label="後台選單">
          <Link href="/dashboard/credentials" className={`brutal-nav-link sidebar-row ${pathname === '/dashboard/credentials' ? 'brutal-nav-link--active' : ''}`}>
            <Users className="h-4 w-4" strokeWidth={2} />帳號管理
          </Link>
          <button type="button" onClick={() => goPosts('calendar')} className={`brutal-nav-link sidebar-row ${onPosts && channel === null && view === 'calendar' ? 'brutal-nav-link--active' : ''}`}>
            <LayoutDashboard className="h-4 w-4" strokeWidth={2} />總覽
            {pending() > 0 && <span className="sidebar-count">{pending()}</span>}
          </button>
          <Link href="/dashboard/auto-reply" className={`brutal-nav-link sidebar-row ${pathname === '/dashboard/auto-reply' ? 'brutal-nav-link--active' : ''}`}>
            <MessageCircleReply className="h-4 w-4" strokeWidth={2} />自動回覆
          </Link>
          <button type="button" onClick={() => goPosts('list')} className={`brutal-nav-link sidebar-row ${onPosts && channel === null && view === 'list' ? 'brutal-nav-link--active' : ''}`}>
            <History className="h-4 w-4" strokeWidth={2} />貼文紀錄
          </button>
          <div className="sidebar-sep" />
          <Link href="/dashboard/help" className={`brutal-nav-link sidebar-row ${pathname === '/dashboard/help' ? 'brutal-nav-link--active' : ''}`}>
            <BookOpen className="h-4 w-4" strokeWidth={2} />說明
          </Link>
        </nav>

        <ChannelsHeader />
        <div className="sidebar-tabs" role="tablist" aria-label="平台">
          {(['threads', 'instagram'] as Platform[]).map(p => (
            <button key={p} type="button" role="tab" aria-selected={tab === p} className={tab === p ? 'is-on' : ''} onClick={() => setTab(p)}>
              <PlatformMark platform={p} size={13} />{p === 'threads' ? 'Threads' : 'IG'}<span>{accounts?.filter(a => a.platform === p).length ?? 0}</span>
            </button>
          ))}
        </div>
        <ul className="sidebar-channels flex-1 px-3" aria-label="頻道">
          {accounts?.filter(a => a.platform === tab).map(account => (
            <li key={account.id}>
              <button type="button" onClick={() => pickChannel(channel === account.id ? null : account.id)} title={`${PLATFORM_NAME[account.platform]} @${account.username}`}
                className={`brutal-nav-link sidebar-row ${onPosts && channel === account.id ? 'brutal-nav-link--active' : ''}`}>
                <ChannelAvatar username={account.username} platform={account.platform} size={26} src={account.avatar_url} />
                <span className="sidebar-channel__name">{account.username}</span>
                {pending(account.id) > 0 && <span className="sidebar-count">{pending(account.id)}</span>}
              </button>
            </li>
          ))}
          {accounts && !accounts.some(a => a.platform === tab) && <li className="px-3 py-2 text-xs" style={{ color: 'var(--faint)' }}>還沒有 {PLATFORM_NAME[tab]} 帳號，按上面的 +</li>}
        </ul>

        <div className="brutal-sidebar__foot p-3">
          {settings.isAdmin && (
            <button onClick={toggleKillSwitch} disabled={loading} className={`brutal-kill ${killSwitch ? 'brutal-kill--on' : ''}`}>
              <span className="brutal-kill__dot" aria-hidden="true" />{killSwitch ? '急停中，點一下恢復' : '自動發文中'}
            </button>
          )}
          <PushToggle />
          <button onClick={logout} className="brutal-logout"><LogOut className="h-4 w-4" strokeWidth={2} />{t.logout}</button>
        </div>
      </aside>
      <main className="brutal-main flex-1 overflow-auto">{children}</main>
    </div>
  );
}

function ChannelsHeader() {
  const { accounts } = useDashboard();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div className="sidebar-channels__head">
      <span>頻道{accounts?.length ? ` · ${accounts.length}` : ''}</span>
      <div className="sidebar-channels__actions" ref={menu}>
        <button type="button" aria-label="連新帳號" title="連新帳號" aria-expanded={open} onClick={() => setOpen(v => !v)}><Plus className="h-3.5 w-3.5" /></button>
        {open && (
          <div className="sidebar-menu" role="menu">
            <a role="menuitem" href="/api/auth/threads/connect"><PlatformMark platform="threads" size={16} />連 Threads</a>
            <a role="menuitem" href="/api/auth/instagram/connect"><PlatformMark platform="instagram" size={16} />連 Instagram</a>
          </div>
        )}
      </div>
    </div>
  );
}
