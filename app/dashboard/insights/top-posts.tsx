'use client';

import { useState } from 'react';
import { ArrowUpRight, Repeat2 } from 'lucide-react';
import { PlatformMark } from '../channel-avatar';
import { askConfirm } from '../confirm-dialog';
import type { TopPost } from '@/lib/insights-report';

// 成效報表 → 表現最好的貼文: most views first; a Threads one can be 轉發 once to put it back in front of followers.
const fmt = (n: number) => n.toLocaleString('zh-TW');

export function TopPosts({ posts }: { posts: TopPost[] }) {
  const [done, setDone] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');

  async function repost(post: TopPost) {
    const yes = await askConfirm('會用同一個帳號在 Threads 上轉發，粉絲會再看到一次。', { title: '轉發這篇？', ok: '轉發' });
    if (!yes) return;
    setBusy(post.id); setError('');
    const res = await fetch('/api/insights/repost', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: post.id }) }).catch(() => null);
    const data = await res?.json().catch(() => ({})) as { error?: string } | undefined;
    setBusy(null);
    if (res?.ok) setDone(prev => new Set([...prev, post.id]));
    else setError(data?.error || '沒轉發成功，等一下再試');
  }

  if (posts.length === 0) return <p className="ins-muted">這段時間的貼文還沒有數字</p>;
  return (
    <>
      {error && <p className="ins-warn">{error}</p>}
      <ol className="top-posts">
        {posts.map(post => {
          const reposted = post.reposted || done.has(post.id);
          return (
            <li key={post.id}>
              <PlatformMark platform={post.platform} size={18} />
              <div className="top-posts__body">
                <p>{post.text || '（沒有文字）'}</p>
                <small>@{post.username}　播放 {fmt(post.views)}　讚 {fmt(post.likes)}　留言 {fmt(post.comments)}　分享 {fmt(post.shares)}</small>
              </div>
              <div className="top-posts__actions">
                {post.url && <a href={post.url} target="_blank" rel="noopener noreferrer" className="post-pill"><ArrowUpRight className="h-3.5 w-3.5" />看貼文</a>}
                {post.platform === 'threads' && (reposted
                  ? <span className="ins-muted">已轉發</span>
                  : <button type="button" className="post-pill" disabled={busy === post.id} onClick={() => void repost(post)}><Repeat2 className="h-3.5 w-3.5" />{busy === post.id ? '轉發中…' : '轉發'}</button>)}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
