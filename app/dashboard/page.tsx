'use client';

import Link from 'next/link';
import { Plus } from 'lucide-react';
import { isSending, useDashboard, type Post, type PostStatus } from './dashboard-context';
import { ChannelAvatar } from './channel-avatar';
import { ScheduleCalendar } from './schedule-calendar';
import { MediaThumb } from './media-thumb';
import { AccountHeader } from './account-header';
import { OverviewPage } from './overview';
import { counterpartOf, crossLabel, jobKind, newJob, requestCrossPost } from './cross-post';

const STATUS: Record<PostStatus, { label: string; tone: string }> = {
  scheduled: { label: '排程中', tone: 'bg-gray-100' },
  publishing: { label: '發送中', tone: 'bg-gray-100' },
  posted: { label: '已發出', tone: 'bg-green-100' },
  failed: { label: '失敗', tone: 'bg-red-100' },
  unknown: { label: '不確定有沒有發出', tone: 'bg-yellow-100' },
};

const formatTime = (ms: number) => new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));

export default function PostsPage() {
  const { accounts, posts, reload, channel, openComposer, notice, setNotice, view, setView } = useDashboard();

  const act = async (method: 'DELETE' | 'PATCH', post: Post) => {
    const res = method === 'DELETE'
      ? await fetch(`/api/compose?id=${post.id}`, { method })
      : await fetch('/api/compose', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: post.id, text: post.text, scheduledAt: null }) });
    const data = await res.json().catch(() => ({}));
    setNotice(res.ok ? '' : data.error || '操作失敗');
    void reload();
  };

  if (accounts === null) return <div className="p-6 text-gray-500">載入中…</div>;
  if (accounts.length === 0) {
    return (
      <div className="p-6">
        <h1>貼文</h1>
        <section className="bg-white p-5 text-sm">還沒有連任何帳號。按左邊「頻道」旁的 +，或<Link href="/dashboard/credentials" className="text-blue-600">到這裡連帳號</Link>。</section>
      </div>
    );
  }

  const current = accounts.find(a => a.id === channel) ?? null;
  // 12-05 首頁是總覽 (沒有月曆); 月曆只在點進某個帳號之後; 「貼文紀錄」= 全部帳號的清單
  if (!current && view !== 'list') return <OverviewPage />;
  const shown = current ? posts.filter(p => p.account_id === current.id) : posts;
  const upcoming = shown.filter(p => p.status === 'scheduled' || p.status === 'publishing').sort((a, b) => a.scheduled_at - b.scheduled_at);
  const history = shown.filter(p => !upcoming.includes(p));
  const sendingCount = shown.filter(isSending).length;
  const failedCount = shown.filter(p => p.status === 'failed' || p.status === 'unknown').length;

  return (
    <div className="p-6">
      {current && <AccountHeader key={current.id} account={current} />}
      <div className="posts-head">
        {current ? <h2 className="posts-head__title">@{current.username} 的貼文</h2> : <h1 className="posts-head__title">貼文紀錄</h1>}
        <div className="posts-head__right">
          {current && <div className="compose-segment" role="tablist" aria-label="檢視方式">
            <button type="button" role="tab" aria-selected={view === 'calendar'} className={view === 'calendar' ? 'is-on' : ''} onClick={() => setView('calendar')}>月曆</button>
            <button type="button" role="tab" aria-selected={view === 'list'} className={view === 'list' ? 'is-on' : ''} onClick={() => setView('list')}>清單</button>
          </div>}
          <button type="button" className="flex items-center gap-1.5 bg-black px-4 py-2 text-sm" onClick={() => openComposer()}><Plus className="h-4 w-4" />新增貼文</button>
        </div>
      </div>
      {(notice || sendingCount > 0 || failedCount > 0) && (
        <div className="posts-status">
          {sendingCount > 0 && <span>發送中 {sendingCount} 篇，好了會變綠色</span>}
          {sendingCount === 0 && notice && <span>{notice}</span>}
          {failedCount > 0 && <button type="button" className="post-link posts-status__fail" onClick={() => setView('list')}>{failedCount} 篇失敗，點這裡看原因</button>}
        </div>
      )}


      {view === 'calendar' ? (
        <ScheduleCalendar posts={shown} onPickDay={at => openComposer(at)} />
      ) : (
        <>
          <h2 className="mb-3">排程中 <span className="text-gray-400">{upcoming.length || ''}</span></h2>
          <PostList posts={upcoming} empty="沒有排程中的貼文" onAction={act} />
          <h2 className="mb-3 mt-8">紀錄</h2>
          <PostList posts={history} empty="還沒有發過" onAction={act} />
        </>
      )}
    </div>
  );
}

function PostList({ posts, empty, onAction }: { posts: Post[]; empty: string; onAction: (method: 'DELETE' | 'PATCH', post: Post) => void }) {
  const { accounts, setSendJob, setNotice, reload } = useDashboard();
  // 12-05 已發出的 → 「也發到 Threads / IG」(另一邊同名帳號), 進度用發送彈窗看
  const cross = async (post: Post) => {
    const made = await requestCrossPost(post.id);
    if ('error' in made) { setNotice(made.error); return; }
    setSendJob(newJob([made.id], jobKind(post)));
    void reload();
  };
  if (posts.length === 0) return <p className="text-sm text-gray-400">{empty}</p>;
  return (
    <div className="bg-white">
      {posts.map(post => (
        <div key={post.id} className="post-row">
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
            {post.platform && <ChannelAvatar username={post.username || '?'} platform={post.platform} size={22} />}
            <span>@{post.username || '已移除的帳號'}</span>
            <span>·</span>
            <span>{formatTime(post.posted_at || post.scheduled_at)}</span>
            <span className={`ml-auto px-2 py-0.5 text-xs ${STATUS[post.status].tone}`}>{isSending(post) ? '發送中' : STATUS[post.status].label}</span>
          </div>
          {post.text && <p className="mt-2 whitespace-pre-wrap text-sm">{post.text}</p>}
          {post.media.length > 0 && (
            <div className="compose-images mt-2">
              {post.media.map(name => <div key={name} className="compose-thumb compose-thumb--small"><MediaThumb name={name} /></div>)}
            </div>
          )}
          {post.error && post.status !== 'posted' && <p className="mt-2 text-xs text-red-700">{post.error}</p>}
          <div className="mt-2 flex gap-3 text-xs">
            {post.status === 'posted' && post.threads_url && <a href={post.threads_url} target="_blank" rel="noopener noreferrer" className="text-blue-600">看貼文</a>}
            {post.status === 'posted' && (() => { const target = counterpartOf(accounts, post.account_id); return target ? <button type="button" className="post-link" onClick={() => void cross(post)}>{crossLabel(target)} @{target.username}</button> : null; })()}
            {post.status === 'failed' && <button type="button" className="post-link" onClick={() => onAction('PATCH', post)}>重新發</button>}
            {(post.status === 'scheduled' || post.status === 'failed') && <button type="button" className="post-link" onClick={() => { if (confirm('確定刪掉這篇？')) onAction('DELETE', post); }}>刪除</button>}
          </div>
        </div>
      ))}
    </div>
  );
}
