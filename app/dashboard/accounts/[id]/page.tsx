'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { Maximize2, Pencil, X, Zap } from 'lucide-react';
import { useDashboard } from '../../dashboard-context';
import { AccountHeader } from '../../account-header';
import { SlotSetting } from '../../slot-setting';
import { MiniCalendar, postDayKey } from '../../mini-calendar';
import { ScheduleCalendar } from '../../schedule-calendar';
import { PostList, PostsStatus, splitPosts } from '../../post-list';
import { QueueList } from '../../queue-list';
import { RespaceControl } from '../../respace-control';

// /dashboard/accounts/<id> — one account. Main column: what is queued (fix it, send it now, drop it), then what it
// posted. Side: post / auto-reply, the account's 發文時段, a small month (picking a day filters both lists).
export default function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { accounts, posts, openComposer } = useDashboard();
  const [day, setDay] = useState<string | null>(null);
  const [bigCalendar, setBigCalendar] = useState(false);

  if (accounts === null) return <div className="p-6 text-gray-500">載入中…</div>;
  const account = accounts.find(a => a.id === Number(id));
  if (!account) return <div className="p-6"><p className="text-sm">找不到這個帳號。<Link href="/dashboard" className="text-blue-600">回總覽</Link></p></div>;

  const mine = posts.filter(p => p.account_id === account.id);
  const allUpcoming = splitPosts(mine).upcoming;
  const { upcoming, history } = splitPosts(day ? mine.filter(p => postDayKey(p) === day) : mine);
  const dayLabel = day ? (() => { const [, m, d] = day.split('-').map(Number); return `${m + 1}/${d}`; })() : '';

  return (
    <div className="p-6">
      <AccountHeader key={account.id} account={account} />
      <div className="acct-layout">
        <div className="acct-main">
          <PostsStatus posts={mine} />
          {day && <p className="acct-day">只看 {dayLabel}<button type="button" className="post-link text-xs" onClick={() => setDay(null)}>看全部</button></p>}
          <div className="posts-head">
            <h2 className="posts-head__title">排程中 {upcoming.length > 0 && <span className="acct-count acct-count--hot">{upcoming.length}</span>}</h2>
            <div className="posts-head__right"><RespaceControl key={`${account.id}-${account.queue_gap}-${account.quiet_start}-${account.quiet_end}`} account={account} posts={allUpcoming} /></div>
          </div>
          <QueueList posts={upcoming} empty={day ? '這天沒有排程' : '沒有排程中的貼文'} />
          <div className="posts-head acct-history-head">
            <h2 className="posts-head__title">發文紀錄 <span className="acct-count">{history.length || ''}</span></h2>
          </div>
          <PostList posts={history} empty={day ? '這天沒有發文' : '還沒有發過'} showAccount={false} />
        </div>
        <aside className="acct-side">
          <div className="acct-side__actions">
            <button type="button" className="acct-side__primary" onClick={() => openComposer(null, [account.id])}><Pencil className="h-4 w-4" />發布貼文</button>
            <Link href="/dashboard/auto-reply" className="acct-side__ghost"><Zap className="h-4 w-4" />自動回覆</Link>
          </div>
          <div className="acct-side__card">
            <div className="acct-side__title"><span>發文時段</span></div>
            <SlotSetting key={account.post_slots ?? ''} account={account} />
          </div>
          <div className="acct-side__card">
            <div className="acct-side__title"><span>月曆</span><button type="button" onClick={() => setBigCalendar(true)} title="看大月曆"><Maximize2 className="h-3.5 w-3.5" />放大</button></div>
            <MiniCalendar posts={mine} picked={day} onPick={setDay} />
          </div>
        </aside>
      </div>

      {bigCalendar && (
        <div className="bigcal-overlay" role="dialog" aria-modal="true" aria-label="月曆" onClick={e => { if (e.target === e.currentTarget) setBigCalendar(false); }}>
          <div className="bigcal-box">
            <header><h2>@{account.username} 的月曆</h2><button type="button" aria-label="關閉" onClick={() => setBigCalendar(false)}><X className="h-4 w-4" /></button></header>
            <ScheduleCalendar posts={mine} onPickDay={at => { setBigCalendar(false); openComposer(at, [account.id]); }} />
          </div>
        </div>
      )}
    </div>
  );
}
