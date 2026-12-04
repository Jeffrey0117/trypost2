'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ComposeForm, type AccountOption } from './compose-form';
import { ScheduleCalendar } from './schedule-calendar';

interface PostRow {
  id: number;
  username: string | null;
  platform: 'threads' | 'instagram' | null;
  text: string;
  media: string[];
  scheduled_at: number;
  status: 'scheduled' | 'publishing' | 'posted' | 'failed' | 'unknown';
  threads_url: string | null;
  error: string | null;
  posted_at: number | null;
}

const STATUS: Record<PostRow['status'], { label: string; tone: string }> = {
  scheduled: { label: '排程中', tone: 'bg-gray-100' },
  publishing: { label: '發送中', tone: 'bg-gray-100' },
  posted: { label: '已發出', tone: 'bg-green-100' },
  failed: { label: '失敗', tone: 'bg-red-100' },
  unknown: { label: '不確定有沒有發出', tone: 'bg-yellow-100' },
};

const formatTime = (ms: number) => new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));

export default function ComposePage() {
  const [accounts, setAccounts] = useState<AccountOption[] | null>(null);
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [notice, setNotice] = useState('');
  const [pickedAt, setPickedAt] = useState<{ at: number; nonce: number } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/compose');
    if (!res.ok) return;
    const data = await res.json();
    setAccounts([...(data.accounts || [])]);
    setPosts([...(data.posts || [])]);
  }, []);

  useEffect(() => {
    const first = setTimeout(() => { void load(); }, 0);
    const timer = setInterval(() => { void load(); }, 30_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [load]);

  const act = async (method: 'DELETE' | 'PATCH', post: PostRow) => {
    const res = method === 'DELETE'
      ? await fetch(`/api/compose?id=${post.id}`, { method })
      : await fetch('/api/compose', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: post.id, text: post.text, scheduledAt: null }) });
    const data = await res.json().catch(() => ({}));
    setNotice(res.ok ? '' : data.error || '操作失敗');
    void load();
  };

  if (accounts === null) return <div className="p-6 text-gray-500">載入中…</div>;

  const upcoming = posts.filter(p => p.status === 'scheduled' || p.status === 'publishing').sort((a, b) => a.scheduled_at - b.scheduled_at);
  const history = posts.filter(p => !upcoming.includes(p));

  return (
    <div className="p-6">
      <h1>發文</h1>
      {accounts.length === 0 ? (
        <section className="bg-white p-5 text-sm">
          還沒有連 Threads 帳號。<Link href="/dashboard/credentials" className="text-blue-600">去連帳號 →</Link>
        </section>
      ) : (
        <ComposeForm accounts={accounts} pickedAt={pickedAt} onDone={message => { setNotice(message); void load(); }} />
      )}
      {notice && <p className="mt-3 text-sm text-gray-600">{notice}</p>}

      <h2 className="mb-3 mt-8">排程月曆</h2>
      <ScheduleCalendar posts={posts} onPickDay={at => setPickedAt({ at, nonce: Date.now() })} />

      <h2 className="mb-3 mt-8">排程中 <span className="text-gray-400">{upcoming.length || ''}</span></h2>
      <PostList posts={upcoming} empty="沒有排程中的貼文" onAction={act} />

      <h2 className="mb-3 mt-8">紀錄</h2>
      <PostList posts={history} empty="還沒有發過" onAction={act} />
    </div>
  );
}

function PostList({ posts, empty, onAction }: { posts: PostRow[]; empty: string; onAction: (method: 'DELETE' | 'PATCH', post: PostRow) => void }) {
  if (posts.length === 0) return <p className="text-sm text-gray-400">{empty}</p>;
  return (
    <div className="bg-white">
      {posts.map(post => (
        <div key={post.id} className="post-row">
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
            <span>{post.platform === 'instagram' ? 'IG' : 'Threads'} @{post.username || '已移除的帳號'}</span>
            <span>·</span>
            <span>{formatTime(post.posted_at || post.scheduled_at)}</span>
            <span className={`ml-auto px-2 py-0.5 text-xs ${STATUS[post.status].tone}`}>{STATUS[post.status].label}</span>
          </div>
          {post.text && <p className="mt-2 whitespace-pre-wrap text-sm">{post.text}</p>}
          {post.media.length > 0 && (
            <div className="compose-images mt-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {post.media.map(name => <div key={name} className="compose-thumb compose-thumb--small"><img src={`/api/media/${name}`} alt="" /></div>)}
            </div>
          )}
          {post.error && post.status !== 'posted' && <p className="mt-2 text-xs text-red-700">{post.error}</p>}
          <div className="mt-2 flex gap-3 text-xs">
            {post.status === 'posted' && post.threads_url && <a href={post.threads_url} target="_blank" rel="noopener noreferrer" className="text-blue-600">看貼文</a>}
            {post.status === 'failed' && <button type="button" className="post-link" onClick={() => onAction('PATCH', post)}>重新發</button>}
            {(post.status === 'scheduled' || post.status === 'failed') && <button type="button" className="post-link" onClick={() => { if (confirm('確定刪掉這篇？')) onAction('DELETE', post); }}>刪除</button>}
          </div>
        </div>
      ))}
    </div>
  );
}
