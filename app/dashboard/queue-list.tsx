'use client';

import { useState } from 'react';
import { Pencil, Send } from 'lucide-react';
import { isSending, useDashboard, type Post } from './dashboard-context';
import { MediaThumb } from './media-thumb';
import { WhenPicker, toLocalInput } from './when-picker';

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
  return async (post: Post, text: string, scheduledAt: number | null): Promise<boolean> => {
    const res = await fetch('/api/compose', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: post.id, text, scheduledAt }) });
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
  const [at, setAt] = useState(toLocalInput(post.scheduled_at));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const ms = new Date(at).getTime();
    if (!Number.isFinite(ms)) return;
    setBusy(true);
    if (await patch(post, text, ms)) onDone();
    setBusy(false);
  };
  return (
    <div className="post-row queue-edit">
      <textarea value={text} onChange={e => setText(e.target.value)} rows={Math.min(12, Math.max(4, text.split('\n').length + 1))} />
      <WhenPicker value={at} onChange={setAt} defaultLeadMin={60} resetValue={toLocalInput(post.scheduled_at)} after={after} />
      <div className="post-actions">
        {post.queued && at !== toLocalInput(post.scheduled_at) ? <span className="text-xs text-gray-500">改了時間就不跟發文時段排隊</span> : null}
        <span className="ml-auto" />
        <button type="button" className="post-link" onClick={onDone}>取消</button>
        <button type="button" className="post-pill queue-edit__save" disabled={busy || !text.trim()} onClick={() => void save()}>儲存</button>
      </div>
    </div>
  );
}

const GAPS: { label: string; minutes: number }[] = [
  { label: '30 分鐘', minutes: 30 }, { label: '1 小時', minutes: 60 }, { label: '2 小時', minutes: 120 }, { label: '3 小時', minutes: 180 },
  { label: '4 小時', minutes: 240 }, { label: '6 小時', minutes: 360 }, { label: '8 小時', minutes: 480 }, { label: '12 小時', minutes: 720 },
];

/** 排程中 header: 每隔 [N] 重排 — the whole list keeps its order, the first keeps its time, the rest follow N apart. */
export function RespaceControl({ accountId, posts }: { accountId: number; posts: Post[] }) {
  const { reload, setNotice } = useDashboard();
  const [gap, setGap] = useState(180);
  const [busy, setBusy] = useState(false);
  const waiting = posts.filter(p => p.status === 'scheduled' && !isSending(p));
  if (waiting.length < 2) return null;
  const run = async () => {
    const label = GAPS.find(g => g.minutes === gap)?.label || '';
    if (!confirm(`${waiting.length} 篇照現在的順序，從 ${formatTime(Math.max(waiting[0].scheduled_at, Date.now()))} 開始，每隔 ${label} 發一篇？`)) return;
    setBusy(true);
    const res = await fetch('/api/compose/respace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId, gapMinutes: gap }) });
    const data = await res.json().catch(() => ({}));
    setNotice(res.ok ? '' : data.error || '重排失敗');
    setBusy(false);
    void reload();
  };
  return (
    <div className="respace">
      <span>每隔</span>
      <select value={gap} onChange={e => setGap(Number(e.target.value))} aria-label="間隔">
        {GAPS.map(g => <option key={g.minutes} value={g.minutes}>{g.label}</option>)}
      </select>
      <button type="button" className="post-pill" disabled={busy} onClick={() => void run()}>重排</button>
    </div>
  );
}
