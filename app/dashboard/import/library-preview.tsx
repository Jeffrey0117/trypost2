'use client';

import Link from 'next/link';
import { useState } from 'react';
import { draftProblem, type LibraryDraft } from '@/lib/library-parse';
import { linksToReply } from '@/lib/post-replies';
import { PLATFORM_NAME, isMeta, useDashboard } from '../dashboard-context';
import { MediaThumb } from '../media-thumb';

// Posts without times: look them over, fix or untick, put them in the 內容庫.
export type LibraryPost = Omit<LibraryDraft, 'images'> & { media: string[]; missing: string; duplicate: string; similar?: string };
const PAGE = 50;

export function LibraryPreview({ posts, onDone }: { posts: LibraryPost[]; onDone: (message: string) => void }) {
  const { accounts } = useDashboard();
  const usable = (accounts ?? []).filter(a => isMeta(a.platform));
  const [items, setItems] = useState(posts);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [ticks, setTicks] = useState<ReadonlyMap<number, boolean>>(new Map());
  const [view, setView] = useState<'all' | 'bad'>('all');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const account = usable.find(a => a.id === accountId);
  const threads = account?.platform !== 'instagram';
  const rows = items.map((item, n) => {
    // judged as it will be saved: on Threads the links go to the reply
    const problem = draftProblem(threads ? { ...item, ...linksToReply(item.text, item.replies) } : item, account?.platform);
    const bad = !!problem || !!item.duplicate || !!item.similar;
    return { item, n, problem, bad, noted: bad || item.issues.length > 0, on: !!item.text.trim() && (ticks.get(n) ?? !bad) };
  });
  const chosen = rows.filter(r => r.on);
  const held = chosen.filter(r => r.problem).length;
  const noted = rows.filter(r => r.noted).length;
  const shown = view === 'bad' ? rows.filter(r => r.noted) : rows;
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const change = (n: number, patch: Partial<LibraryPost>) => setItems(items.map((item, k) => (k === n ? { ...item, ...patch } : item)));

  const send = async () => {
    if (!account || !chosen.length || busy) return;
    setBusy(true); setError('');
    const res = await fetch('/api/library', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: account.id, items: chosen.map(r => r.item) }) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) { setError(data.error || '沒存成功，再試一次'); return; }
    onDone([`放進內容庫 ${data.added} 篇`, data.held ? `其中 ${data.held} 篇有問題，先暫停` : '', data.skipped ? `略過重複 ${data.skipped} 篇` : ''].filter(Boolean).join('，'));
  };

  return (
    <div className="import-preview">
      <div className="import-controls">
        <label>帳號
          <select value={accountId ?? ''} onChange={e => setAccountId(Number(e.target.value) || null)}>
            <option value="">選一個帳號</option>{usable.map(a => <option key={a.id} value={a.id}>{PLATFORM_NAME[a.platform]} @{a.username}</option>)}
          </select>
        </label>
        <button type="button" className="bg-black" disabled={!account || !chosen.length || busy} onClick={() => void send()}>{busy ? '存…' : `放進內容庫（${chosen.length} 篇）`}</button>
      </div>
      <p className="ar-hint mb-3">共 {items.length} 篇，沒有指定時間，會先放進內容庫。{noted > 0 && `有 ${noted} 篇要看一下；重複、很像、缺圖、太長的預設不勾。`}{held > 0 && `勾選的有 ${held} 篇還不能發，會先暫停。`}</p>
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
      {noted > 0 && (
        <div className="compose-segment mb-3" role="group" aria-label="顯示">
          <button type="button" aria-pressed={view === 'all'} className={view === 'all' ? 'is-on' : ''} onClick={() => { setView('all'); setPage(0); }}>全部 {items.length}</button>
          <button type="button" aria-pressed={view === 'bad'} className={view === 'bad' ? 'is-on' : ''} onClick={() => { setView('bad'); setPage(0); }}>要看一下 {noted}</button>
        </div>
      )}
      <ol className="import-list import-list--library">
        {shown.slice(page * PAGE, (page + 1) * PAGE).map(({ item, n, problem, on }) => (
          <li key={n} className={on ? '' : 'is-off'}>
            <input type="checkbox" checked={on} disabled={!item.text.trim()} aria-label={`匯入 ${item.code || `第 ${n + 1} 篇`}`} onChange={e => setTicks(new Map(ticks).set(n, e.target.checked))} />
            <div>
              <p className="lib-muted">{[item.code || `第 ${n + 1} 篇`, item.topic, item.series && `${item.series}${item.seriesNumber === null ? '' : ` #${item.seriesNumber}`}`, item.strategies.join('、'), item.contentType === 'timely' && '時效'].filter(Boolean).join(' · ')}</p>
              <textarea value={item.text} rows={Math.min(10, item.text.split('\n').length + 1)} aria-label="正文" onChange={e => change(n, { text: e.target.value, similar: '' })} />
              {[item.duplicate && `重複：跟${item.duplicate}一樣`, item.similar && `相似：${item.similar}`, problem, ...item.issues].filter(Boolean).map(w => <span key={String(w)} className="lib-warn">{w}</span>)}
              <Replies item={item} threads={threads} />
              {item.missing && <button type="button" className="lib-link" onClick={() => change(n, { missing: '' })}>不附這張圖了</button>}
              {item.media.length > 0 && <div className="import-thumbs">{item.media.map(m => <MediaThumb key={m} name={m} />)}</div>}
            </div>
          </li>
        ))}
      </ol>
      {pages > 1 && (
        <div className="lib-pager">
          <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>上一頁</button><span>{page + 1} / {pages}</span>
          <button type="button" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>下一頁</button>
        </div>
      )}
      <p className="ar-hint mt-3">放進去之後，到 <Link href="/dashboard/library" className="underline">內容庫</Link> 改標籤、打開自動補貨。</p>
    </div>
  );
}

/** What goes under the post: its own reply, and the links that will leave the words (Threads). */
function Replies({ item, threads }: { item: LibraryPost; threads: boolean }) {
  const { text, replies } = threads ? linksToReply(item.text, item.replies) : { text: item.text, replies: item.replies };
  if (!replies.length) return null;
  return (
    <div className="thread-peek">
      <span className="lib-muted">{text === item.text ? '底下的留言' : '網址會移到底下的留言'}</span>
      <ol>{replies.map((r, i) => <li key={i}>{r}</li>)}</ol>
    </div>
  );
}
