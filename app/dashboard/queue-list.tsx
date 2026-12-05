'use client';

import { useState } from 'react';
import { Pencil, Send } from 'lucide-react';
import { isSending, useDashboard, type Post } from './dashboard-context';
import { MediaThumb } from './media-thumb';
import { WhenPicker, toLocalInput } from './when-picker';
import { ThreadReplies, threadProblem } from './thread-replies';

// 排程中, newest at the top and the next one to go out at the bottom (posts come in soonest-first).
// Full size (an account page's main column): read the whole post, fix the words or the time, send it now, or drop it.
const formatTime = (ms: number) => new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));

export function QueueList({ posts, empty }: { posts: Post[]; empty: string }) {
  const [editing, setEditing] = useState<number | null>(null);
  if (posts.length === 0) return <p className="text-sm text-gray-400">{empty}</p>;
  return (
    <div className="bg-white">
      {posts.map((post, i) => ({ post, after: i > 0 ? posts[i - 1].scheduled_at : undefined })).reverse().map(({ post, after }) => editing === post.id
        ? <QueueEdit key={post.id} post={post} after={after} onDone={() => setEditing(null)} />
        : <QueueRow key={post.id} post={post} onEdit={() => setEditing(post.id)} />)}
    </div>
  );
}

function usePatch() {
  const { reload, setNotice } = useDashboard();
  return async (post: Post, text: string, scheduledAt: number | null, thread?: string[]): Promise<boolean> => {
    const res = await fetch('/api/compose', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: post.id, text, scheduledAt, thread }) });
    const data = await res.json().catch(() => ({}));
    setNotice(res.ok ? '' : data.error || '改不了');
    void reload();
    return res.ok;
  };
}

function QueueRow({ post, onEdit }: { post: Post; onEdit: () => void }) {
  const { reload, setNotice } = useDashboard();
  const patch = usePatch();
  const sending = isSending(post);
  const remove = async () => {
    if (!confirm('確定刪掉這篇排程？')) return;
    const res = await fetch(`/api/compose?id=${post.id}`, { method: 'DELETE' });
    setNotice(res.ok ? '' : (await res.json().catch(() => ({}))).error || '刪不掉');
    void reload();
  };
  return (
    <div className="post-row">
      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
        <span>{sending ? '發送中…' : formatTime(post.scheduled_at)}</span>
        {post.queued ? <span className="queue-tag" title="跟著發文時段走，改時段會自動重排">排隊</span> : null}
        {post.kind === 'story' && <span className="post-kind">限時動態</span>}
      </div>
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
          <button type="button" className="post-pill" onClick={() => { if (confirm('現在就發這篇？')) void patch(post, post.text, null); }}><Send className="h-3.5 w-3.5" />現在發</button>
          <button type="button" className="post-link" onClick={() => void remove()}>刪除</button>
        </div>
      )}
    </div>
  );
}

function QueueEdit({ post, after, onDone }: { post: Post; after?: number; onDone: () => void }) {
  const patch = usePatch();
  const [text, setText] = useState(post.text);
  const [thread, setThread] = useState<string[]>(post.replies ?? []);
  const isThreads = post.platform === 'threads';
  const [at, setAt] = useState(toLocalInput(post.scheduled_at));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const ms = new Date(at).getTime();
    if (!Number.isFinite(ms)) return;
    setBusy(true);
    if (await patch(post, text, ms, isThreads ? thread : undefined)) onDone();
    setBusy(false);
  };
  return (
    <div className="post-row queue-edit">
      <textarea value={text} onChange={e => setText(e.target.value)} rows={Math.min(12, Math.max(4, text.split('\n').length + 1))} />
      {isThreads && <ThreadReplies replies={thread} onChange={setThread} />}
      <WhenPicker value={at} onChange={setAt} defaultLeadMin={60} resetValue={toLocalInput(post.scheduled_at)} after={after} />
      <div className="post-actions">
        {post.queued && at !== toLocalInput(post.scheduled_at) ? <span className="text-xs text-gray-500">改了時間就固定在這個時間，不跟著排隊</span> : null}
        <span className="ml-auto" />
        <button type="button" className="post-link" onClick={onDone}>取消</button>
        <button type="button" className="post-pill queue-edit__save" disabled={busy || !text.trim() || !!threadProblem(thread)} onClick={() => void save()}>儲存</button>
      </div>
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
