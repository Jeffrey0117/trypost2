'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { useDashboard } from '../../dashboard-context';
import { AccountHeader } from '../../account-header';
import { MiniCalendar, postDayKey } from '../../mini-calendar';
import { PostList, PostsStatus, splitPosts } from '../../post-list';

// /dashboard/accounts/<id> — one account: who it is, then what it posted (main column) and a small month (side).
// Mostly you come here to check: is the next one queued, did the last ones go out.
export default function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { accounts, posts, openComposer } = useDashboard();
  const [day, setDay] = useState<string | null>(null);

  if (accounts === null) return <div className="p-6 text-gray-500">載入中…</div>;
  const account = accounts.find(a => a.id === Number(id));
  if (!account) return <div className="p-6"><p className="text-sm">找不到這個帳號。<Link href="/dashboard" className="text-blue-600">回總覽</Link></p></div>;

  const mine = posts.filter(p => p.account_id === account.id);
  const shown = day ? mine.filter(p => postDayKey(p) === day) : mine;
  const { upcoming, history } = splitPosts(shown);
  const dayLabel = day ? (() => { const [, m, d] = day.split('-').map(Number); return `${m + 1}/${d}`; })() : '';

  return (
    <div className="p-6">
      <AccountHeader key={account.id} account={account} />
      <div className="acct-layout">
        <div className="acct-main">
          <div className="posts-head">
            <h2 className="posts-head__title">{day ? `${dayLabel} 的貼文` : '貼文'}</h2>
            {day && <button type="button" className="post-link text-xs" onClick={() => setDay(null)}>看全部</button>}
            <div className="posts-head__right">
              <button type="button" className="flex items-center gap-1.5 bg-black px-4 py-2 text-sm" onClick={() => openComposer(null, [account.id])}><Plus className="h-4 w-4" />幫它發文</button>
            </div>
          </div>
          <PostsStatus posts={mine} />
          <h3 className="acct-sub">排程中 <span>{upcoming.length || ''}</span></h3>
          <PostList posts={upcoming} empty={day ? '這天沒有排程' : '沒有排程中的貼文'} showAccount={false} />
          <h3 className="acct-sub">紀錄 <span>{history.length || ''}</span></h3>
          <PostList posts={history} empty={day ? '這天沒有發文' : '還沒有發過'} showAccount={false} />
        </div>
        <aside className="acct-side">
          <MiniCalendar posts={mine} picked={day} onPick={setDay} />
        </aside>
      </div>
    </div>
  );
}
