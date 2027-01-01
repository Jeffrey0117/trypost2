'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BarChart3, BookOpen, Bookmark, FileArchive, Compass, GalleryHorizontal, Grid3x3, LayoutDashboard, Library, Lightbulb, History, Menu, MessageCircleReply, Plus, Users, X, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { DashboardProvider, PLATFORM_NAME, useDashboard, type Platform } from './dashboard-context';
import { ChannelAvatar, PlatformMark } from './channel-avatar';
import { ComposerDialog } from './composer-dialog';
import { AutoReload } from './auto-reload';
import { BrandMark } from './brand-mark';
import { UserMenu } from './user-menu';
import { SendProgress } from './send-progress';
import { ConfirmHost } from './confirm-dialog';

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
        <AutoReload />
        <SendProgress />
        <ConfirmHost />
      </DashboardProvider>
    </I18nProvider>
  );
}

function DashboardShell({ children, settings }: { children: React.ReactNode; settings: SettingsState }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const { accounts, posts, channel, openComposer } = useDashboard();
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
  // Show one network at a time. Opening an account switches the tab to its network once;
  // after that the tabs are yours to click (they used to be locked to the open account — the "輪流失效" bug).
  const channelPlatform = accounts?.find(a => a.id === channel)?.platform ?? null;
  const [tab, setTab] = useState<Platform>('threads');
  const [followed, setFollowed] = useState<number | null>(null);
  if (channel !== followed && (channel === null || channelPlatform)) {   // wait until the account list has loaded
    setFollowed(channel);
    if (channelPlatform && channelPlatform !== tab) setTab(channelPlatform);
  }
  const active = (href: string) => pathname === href ? 'brutal-nav-link--active' : '';
  // Phone 發布: on an account page write as that account; anywhere else go to the account picker on the home page.
  const phoneNewPost = () => {
    if (channel) { openComposer(null, [channel], { quick: true }); return; }
    if (pathname !== '/dashboard') router.push('/dashboard');
    document.querySelector('.brutal-main')?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // 手機：側邊欄是抽屜，換頁或選了頻道就收起來
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuKey, setMenuKey] = useState(`${pathname}|${channel}`);
  if (menuKey !== `${pathname}|${channel}`) {
    setMenuKey(`${pathname}|${channel}`);
    if (menuOpen) setMenuOpen(false);
  }
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  return (
    <div className="brutal-app flex min-h-[100dvh] overflow-hidden">
      <header className="mobile-bar">
        <button type="button" className="mobile-bar__menu" aria-label="開啟選單" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu className="h-5 w-5" /></button>
        <Link href="/dashboard" className="brutal-brand"><BrandMark size={24} /><span className="brutal-brand__name">{t.appName}</span></Link>
        <button type="button" className="mobile-bar__new" onClick={phoneNewPost} disabled={!accounts?.length}><Plus className="h-4 w-4" />發布</button>
      </header>
      {menuOpen && <div className="sidebar-backdrop" onClick={() => setMenuOpen(false)} aria-hidden="true" />}
      <aside className={`brutal-sidebar flex shrink-0 flex-col ${menuOpen ? 'is-open' : ''}`}>
        <button type="button" className="sidebar-close" aria-label="關閉選單" onClick={() => setMenuOpen(false)}><X className="h-5 w-5" /></button>
        <div className="px-5 pb-3 pt-5">
          <Link href="/dashboard" className="brutal-brand"><BrandMark size={28} /><span className="brutal-brand__name">{t.appName}</span></Link>
        </div>
        <div className="sidebar-actions px-3 pb-3">
          <button type="button" className="sidebar-new" onClick={() => openComposer()} disabled={!accounts?.length}><Plus className="h-5 w-5" />發布貼文</button>
          <Link href="/dashboard/auto-reply" className="sidebar-new sidebar-new--alt"><Zap className="h-5 w-5" />自動回覆</Link>
        </div>
        <nav className="px-3" aria-label="後台選單">
          <Link href="/dashboard"className={`brutal-nav-link sidebar-row ${active('/dashboard')}`}>
            <LayoutDashboard className="h-4 w-4" strokeWidth={2} />總覽
          </Link>
          <Link href="/dashboard/history" className={`brutal-nav-link sidebar-row ${active('/dashboard/history')}`}>
            <History className="h-4 w-4" strokeWidth={2} />貼文紀錄
            {pending() > 0 && <span className="sidebar-count">{pending()}</span>}
          </Link>
          <Link href="/dashboard/auto-reply" className={`brutal-nav-link sidebar-row ${active('/dashboard/auto-reply')}`}>
            <MessageCircleReply className="h-4 w-4" strokeWidth={2} />自動回覆
          </Link>
          <Link href="/dashboard/credentials" className={`brutal-nav-link sidebar-row ${active('/dashboard/credentials')}`}>
            <Users className="h-4 w-4" strokeWidth={2} />帳號管理
          </Link>
          <div className="sidebar-sep" />
          <Link href="/dashboard/library" className={`brutal-nav-link sidebar-row ${active('/dashboard/library')}`}>
            <Library className="h-4 w-4" strokeWidth={2} />內容庫
          </Link>
          <Link href="/dashboard/materials" className={`brutal-nav-link sidebar-row ${active('/dashboard/materials')}`}>
            <Lightbulb className="h-4 w-4" strokeWidth={2} />素材庫
          </Link>
          <Link href="/dashboard/saved" className={`brutal-nav-link sidebar-row ${active('/dashboard/saved')}`}>
            <Bookmark className="h-4 w-4" strokeWidth={2} />收藏
          </Link>
          <Link href="/dashboard/patrol" className={`brutal-nav-link sidebar-row ${active('/dashboard/patrol')}`}>
            <Compass className="h-4 w-4" strokeWidth={2} />海巡
          </Link>
          <Link href="/dashboard/cards" className={`brutal-nav-link sidebar-row ${active('/dashboard/cards')}`}>
            <GalleryHorizontal className="h-4 w-4" strokeWidth={2} />圖卡
          </Link>
          <Link href="/dashboard/import" className={`brutal-nav-link sidebar-row ${active('/dashboard/import')}`}>
            <FileArchive className="h-4 w-4" strokeWidth={2} />匯入
          </Link>
          <Link href="/dashboard/insights" className={`brutal-nav-link sidebar-row ${active('/dashboard/insights')}`}>
            <BarChart3 className="h-4 w-4" strokeWidth={2} />成效
          </Link>
          <Link href="/dashboard/matrix" className={`brutal-nav-link sidebar-row ${active('/dashboard/matrix')}`}>
            <Grid3x3 className="h-4 w-4" strokeWidth={2} />矩陣
          </Link>
          <Link href="/dashboard/help" className={`brutal-nav-link sidebar-row ${active('/dashboard/help')}`}>
            <BookOpen className="h-4 w-4" strokeWidth={2} />說明
          </Link>
        </nav>

        <ChannelsHeader />
        <div className="sidebar-tabs" role="tablist" aria-label="平台">
          {(['threads', 'instagram', 'youtube', 'dcard'] as Platform[]).map(p => (
            <button key={p} type="button" role="tab" aria-selected={tab === p} aria-label={PLATFORM_NAME[p]} title={PLATFORM_NAME[p]} className={tab === p ? 'is-on' : ''} onClick={() => setTab(p)}>
              <PlatformMark platform={p} size={13} />{tab === p && (p === 'instagram' ? 'IG' : PLATFORM_NAME[p])}<span>{accounts?.filter(a => a.platform === p).length ?? 0}</span>
            </button>
          ))}
        </div>
        <ul className="sidebar-channels flex-1 px-3" aria-label="頻道">
          {accounts?.filter(a => a.platform === tab).map(account => (
            <li key={account.id}>
              <Link href={`/dashboard/accounts/${account.id}`} title={`${PLATFORM_NAME[account.platform]} @${account.username}`}
                className={`brutal-nav-link sidebar-row ${channel === account.id ? 'brutal-nav-link--active' : ''}`}>
                <ChannelAvatar username={account.username} platform={account.platform} size={26} src={account.avatar_url} />
                <span className="sidebar-channel__name">{account.username}</span>
                {pending(account.id) > 0 && <span className="sidebar-count">{pending(account.id)}</span>}
              </Link>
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
          <UserMenu onLogout={() => void logout()} />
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
            <a role="menuitem" href="/api/auth/youtube/connect"><PlatformMark platform="youtube" size={16} />連 YouTube</a>
            <Link role="menuitem" href="/dashboard/credentials?platform=dcard" onClick={() => setOpen(false)}><PlatformMark platform="dcard" size={16} />加 Dcard</Link>
          </div>
        )}
      </div>
    </div>
  );
}
