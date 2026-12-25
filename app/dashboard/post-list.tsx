'use client';

import { isSending, isWaitingForBrowser, useDashboard, type Post, type PostStatus } from './dashboard-context';
import { ChannelAvatar } from './channel-avatar';
import { MediaThumb } from './media-thumb';
import { askConfirm } from './confirm-dialog';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, CopyPlus } from 'lucide-react';
import { counterpartOf, jobKind, newJob } from './cross-post';
import { CrossButton, CrossConfirm } from './cross-confirm';
import type { Account } from './dashboard-context';

// One list of posts (used by 貼文紀錄 and by an account's page): status, text, media, and what you can do with it.
const STATUS: Record<PostStatus, { label: string; tone: string }> = {
  scheduled: { label: '排程中', tone: 'bg-gray-100' },
  publishing: { label: '發送中', tone: 'bg-gray-100' },
  posted: { label: '已發出', tone: 'bg-green-100' },
  failed: { label: '失敗', tone: 'bg-red-100' },
  unknown: { label: '不確定有沒有發出', tone: 'bg-yellow-100' },
};

const formatTime = (ms: number) => new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));

/** Retry / delete, shared by every list. */
function usePostActions() {
  const { reload, setNotice, setSendJob } = useDashboard();
  const act = async (method: 'DELETE' | 'PATCH', post: Post) => {
    const res = method === 'DELETE'
      ? await fetch(`/api/compose?id=${post.id}`, { method })
      : await fetch('/api/compose', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: post.id, text: post.text, scheduledAt: null }) });
    const data = await res.json().catch(() => ({}));
    setNotice(res.ok ? '' : data.error || '操作失敗');
    // 重新發: the list is reloaded first so the popup does not open on the old "失敗" row.
    await reload();
    if (res.ok && method === 'PATCH' && post.platform !== 'dcard') setSendJob(newJob([post.id], jobKind(post)));
  };
  return { act };
}

/** The "發送中 N 篇 / N 篇失敗" line above a list. */
export function PostsStatus({ posts }: { posts: Post[] }) {
  const { notice } = useDashboard();
  const sending = posts.filter(isSending).length;
  const failed = posts.filter(p => p.status === 'failed' || p.status === 'unknown').length;
  if (!notice && !sending && !failed) return null;
  return (
    <div className="posts-status">
      {sending > 0 && <span>發送中 {sending} 篇，好了會變綠色</span>}
      {sending === 0 && notice && <span>{notice}</span>}
      {failed > 0 && <Link href="/dashboard/history?show=failed" className="posts-status__fail">{failed} 篇失敗，點這裡看是哪幾篇 →</Link>}
    </div>
  );
}

export function PostList({ posts, empty, showAccount = true }: { posts: Post[]; empty: string; showAccount?: boolean }) {
  const { accounts, copyInComposer } = useDashboard();
  const { act } = usePostActions();
  // 已發出的 → 「也發到 Threads / IG」(另一邊同名帳號): 先確認, 進度用發送彈窗看
  const [confirming, setConfirming] = useState<{ post: Post; target: Account } | null>(null);
  if (posts.length === 0) return <p className="text-sm text-gray-400">{empty}</p>;
  return (
    <div className="bg-white">
      {confirming && <CrossConfirm post={confirming.post} target={confirming.target} onClose={() => setConfirming(null)} />}
      {posts.map(post => {
        const target = post.status === 'posted' && post.kind !== 'story' ? counterpartOf(accounts, post.account_id) : undefined;
        return (
          <div key={post.id} className="post-row">
            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
              {showAccount && post.platform && <ChannelAvatar username={post.username || '?'} platform={post.platform} size={22} src={accounts?.find(a => a.id === post.account_id)?.avatar_url} />}
              {showAccount && <><span>@{post.username || '已移除的帳號'}</span><span>·</span></>}
              <span>{formatTime(post.posted_at || post.scheduled_at)}</span>
              {post.kind === 'story' && <span className="post-kind">限時動態</span>}
              <span className={`ml-auto px-2 py-0.5 text-xs ${STATUS[post.status].tone}`}>{isSending(post) ? '發送中' : isWaitingForBrowser(post) ? '等瀏覽器來領' : STATUS[post.status].label}</span>
            </div>
            {post.title && <p className="mt-2 text-sm"><b>{post.title}</b> <span className="text-xs text-gray-500">{post.board}</span></p>}
            {post.text && <p className="mt-2 whitespace-pre-wrap text-sm">{post.text}</p>}
            {post.media.length > 0 && (
              <div className="compose-images mt-2">
                {post.media.map(name => <div key={name} className="compose-thumb compose-thumb--small"><MediaThumb name={name} /></div>)}
              </div>
            )}
            {post.error && post.status !== 'posted' && <p className="mt-2 text-xs text-red-700">{post.error}</p>}
            {post.status === 'posted' && (post.replies?.length ?? 0) > 0 && <p className="mt-2 text-xs text-gray-500">串了 {post.replies?.length} 則留言{post.reply_error ? '' : '，都發出去了'}</p>}
            {post.reply_error && <p className="mt-1 text-xs text-red-700">{post.reply_error}</p>}
            <div className="post-actions">
              {post.status === 'posted' && post.threads_url && <a href={post.threads_url} target="_blank" rel="noopener noreferrer" className="post-pill"><ArrowUpRight className="h-3.5 w-3.5" />看貼文</a>}
              {post.status !== 'scheduled' && post.status !== 'publishing' && <button type="button" className="post-pill" title="帶著這篇的內容開新的一篇，小改再排" onClick={() => copyInComposer(post)}><CopyPlus className="h-3.5 w-3.5" />再排一篇</button>}
              {target && <CrossButton post={post} target={target} onClick={(p, t) => setConfirming({ post: p, target: t })} />}
              {post.status === 'failed' && <button type="button" className="post-link" onClick={() => void act('PATCH', post)}>重新發</button>}
              {post.status === 'unknown' && <button type="button" className="post-link" onClick={() => { void askConfirm('先到平台上確認這篇真的沒發出去，再重新發，不然會重複。', { title: '重新發這篇？', ok: '重新發' }).then(yes => { if (yes) void act('PATCH', post); }); }}>重新發</button>}
              {post.status === 'posted' && post.platform === 'threads' && <button type="button" className="post-link" onClick={() => { void askConfirm('Threads 上的這篇也會一起刪掉，找不回來。', { title: '刪掉這篇已發出的貼文？', ok: '刪除', danger: true }).then(yes => { if (yes) void act('DELETE', post); }); }}>刪除</button>}
              {(post.status === 'scheduled' || post.status === 'failed' || post.status === 'unknown') && <button type="button" className="post-link" onClick={() => { void askConfirm('刪掉就找不回來了。', { title: '刪掉這篇？', ok: '刪除', danger: true }).then(yes => { if (yes) void act('DELETE', post); }); }}>刪除</button>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** 排程中 (oldest first) + 紀錄 (newest first). */
export function splitPosts(posts: Post[]): { upcoming: Post[]; history: Post[] } {
  const upcoming = posts.filter(p => p.status === 'scheduled' || p.status === 'publishing').sort((a, b) => a.scheduled_at - b.scheduled_at);
  const history = posts.filter(p => !upcoming.includes(p)).sort((a, b) => (b.posted_at || b.scheduled_at) - (a.posted_at || a.scheduled_at));
  return { upcoming, history };
}
