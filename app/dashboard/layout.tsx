'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LayoutDashboard, Calendar, FileText, Settings, Shield, BarChart3, LogOut, ExternalLink, MessageCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { I18nProvider, useI18n } from '@/lib/i18n';

const menuItems = [
  { icon: LayoutDashboard, label: '總覽', href: '/dashboard' },
  { icon: FileText, label: '貼文', href: '/dashboard/posts' },
  { icon: Calendar, label: '排程', href: '/dashboard/schedule' },
  { icon: BarChart3, label: '成效', href: '/dashboard/analytics' },
  { icon: MessageCircle, label: '自動回覆', href: '/dashboard/replies' },
  { icon: Shield, label: '帳號連線', href: '/dashboard/credentials' },
  { icon: ExternalLink, label: '素材來源', href: '/dashboard/sources' },
  { icon: Settings, label: '設定', href: '/dashboard/settings' },
] as const;

type SettingsState = { kill_switch?: string };

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<SettingsState>({});
  const noop = useCallback(() => undefined, []);

  useEffect(() => {
    fetch('/api/settings').then(r => r.json()).then(data => setSettings({ ...(data.settings || {}) })).catch(() => undefined);
  }, []);

  return <I18nProvider locale="id" onLocaleChange={noop}><DashboardShell settings={settings}>{children}</DashboardShell></I18nProvider>;
}

function DashboardShell({ children, settings }: { children: React.ReactNode; settings: SettingsState }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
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
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  };

  return (
    <div className="brutal-app flex min-h-[100dvh] overflow-hidden">
      <aside className="brutal-sidebar flex shrink-0 flex-col">
        <div className="px-5 pb-3 pt-5">
          <Link href="/dashboard" className="brutal-brand"><span className="brutal-brand__name">{t.appName}</span></Link>
        </div>
        <nav className="flex-1 px-3" aria-label="後台選單">
          {menuItems.map((item) => {
            const isActive = pathname === item.href;
            return <Link key={item.href} href={item.href} className={`brutal-nav-link flex items-center gap-3 px-3 py-2 text-sm ${isActive ? 'brutal-nav-link--active' : ''}`}><item.icon className="h-4 w-4" strokeWidth={2} />{item.label}</Link>;
          })}
        </nav>
        <div className="brutal-sidebar__foot p-3">
          <button onClick={toggleKillSwitch} disabled={loading} className={`brutal-kill ${killSwitch ? 'brutal-kill--on' : ''}`}>
            <span className="brutal-kill__dot" aria-hidden="true" />{killSwitch ? '急停中，點一下恢復' : '自動發文中'}
          </button>
          <button onClick={logout} className="brutal-logout"><LogOut className="h-4 w-4" strokeWidth={2} />{t.logout}</button>
        </div>
      </aside>
      <main className="brutal-main flex-1 overflow-auto">{children}</main>
    </div>
  );
}
