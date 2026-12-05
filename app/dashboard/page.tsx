'use client';

import Link from 'next/link';
import { useDashboard } from './dashboard-context';
import { OverviewPage } from './overview';

// /dashboard — the overview. Other pages have their own URLs: /dashboard/history (貼文紀錄), /dashboard/accounts/<id>.
export default function DashboardHome() {
  const { accounts } = useDashboard();
  if (accounts === null) return <div className="p-6 text-gray-500">載入中…</div>;
  if (accounts.length === 0) {
    return (
      <div className="p-6">
        <h1>總覽</h1>
        <section className="bg-white p-5 text-sm">還沒有連任何帳號。<Link href="/dashboard/credentials" className="text-blue-600">到帳號管理連帳號</Link>。</section>
      </div>
    );
  }
  return <OverviewPage />;
}
