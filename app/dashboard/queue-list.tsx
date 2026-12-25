'use client';

import { useState } from 'react';
import { CopyPlus, Pencil, Send } from 'lucide-react';
import { isSending, isWaitingForBrowser, useDashboard, type Post } from './dashboard-context';
import { MediaThumb } from './media-thumb';
import { askConfirm } from './confirm-dialog';
import { jobKind, newJob } from './cross-post';

// 排程中, newest at the top and the next one to go out at the bottom (posts come in soonest-first).
// Full size (an account page's main column): read the whole post, open it in the composer to change anything, send it now, or drop it.
const formatTime = (ms: number) => new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));

export function QueueList({ posts, empty }: { posts: Post[]; empty: string }) {
  const { editInComposer } = useDashboard();
  if (posts.length === 0) return <p className="text-sm text-gray-400">{empty}</p>;
  return (
    <div className="bg-white">
      {[...posts].reverse().map(post => <QueueRow key={post.id} post={post} onEdit={() => editInComposer(post)} />)}
    </div>
  );
}

function usePatch() {
  const { reload, setNotice, setSendJob } = useDashboard();
  return async (post: Post, text: string, scheduledAt: number | null): Promise<boolean> => {
    const res = await fetch('/api/compose', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: post.id, text, scheduledAt }) });
    const data = await res.json().catch(() => ({}));
    setNotice(res.ok ? '' : data.error || '改不了');
    await reload();
    // 現在發 (no time given): follow it in the progress popup, like a new post.
    if (res.ok && scheduledAt === null && post.platform !== 'dcard') setSendJob(newJob([post.id], jobKind(post)));
    return res.ok;
  };
}

function QueueRow({ post, onEdit }: { post: Post; onEdit: () => void }) {
  const { reload, setNotice, copyInComposer } = useDashboard();
  const patch = usePatch();
  const sending = isSending(post);
  const remove = async () => {
    if (!await askConfirm('刪掉之後，排在後面的會往前補上。', { title: '刪掉這篇排程？', ok: '刪除', danger: true })) return;
    const res = await fetch(`/api/compose?id=${post.id}`, { method: 'DELETE' });
    setNotice(res.ok ? '' : (await res.json().catch(() => ({}))).error || '刪不掉');
    void reload();
  };
  return (
    <div className="post-row">
      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
        <span>{sending ? (post.platform === 'dcard' ? '瀏覽器處理中…' : '發送中…') : isWaitingForBrowser(post) ? '等瀏覽器來領，打開登入那個帳號的 Dcard' : formatTime(post.scheduled_at)}</span>
        {post.queued ? <span className="queue-tag" title="跟著發文時段走，改時段會自動重排">排隊</span> : null}
        {post.kind === 'story' && <span className="post-kind">限時動態</span>}
      </div>
      {post.title && <p className="mt-2 text-sm"><b>{post.title}</b> <span className="text-xs text-gray-500">{post.board}</span></p>}
      {post.text && <p className="mt-2 whitespace-pre-wrap text-sm">{post.text}</p>}
      <ThreadPeek replies={post.replies ?? []} />
      {post.media.length > 0 && (
        <div className="compose-images mt-2">
          {post.media.map(name => <div key={name} className="compose-thumb compose-thumb--small"><MediaThumb name={name} /></div>)}
        </div>
      )}
      {!sending && post.status === 'scheduled' && (
        <div className="post-actions">
          <button type="button" className="post-pill" onClick={onEdit}><Pencil className="h-3.5 w-3.5" />修改</button>
          <button type="button" className="post-pill" onClick={() => { void askConfirm('不等排程時間，馬上發出去。', { title: '現在就發這篇？', ok: '現在發' }).then(yes => { if (yes) void patch(post, post.text, null); }); }}><Send className="h-3.5 w-3.5" />現在發</button>
          <button type="button" className="post-pill" title="帶著這篇的內容開新的一篇，小改再排" onClick={() => copyInComposer(post)}><CopyPlus className="h-3.5 w-3.5" />再排一篇</button>
          <button type="button" className="post-link" onClick={() => void remove()}>刪除</button>
        </div>
      )}
    </div>
  );
}

/** 「＋N 則留言」 under a queued post; tap to read the chain. */
function ThreadPeek({ replies }: { replies: string[] }) {
  const [open, setOpen] = useState(false);
  if (replies.length === 0) return null;
  return (
    <div className="thread-peek">
      <button type="button" className="thread-peek__toggle" onClick={() => setOpen(v => !v)}>{open ? '收起留言' : `＋${replies.length} 則留言`}</button>
      {open && <ol>{replies.map((r, i) => <li key={i}>{r}</li>)}</ol>}
    </div>
  );
}
