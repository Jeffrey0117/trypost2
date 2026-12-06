'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { isSending, useDashboard, type Account, type Post } from './dashboard-context';
import { DEFAULT_QUIET, formatMinutes, layoutByGap } from '@/lib/slot-times';

// 排程中 header: 每隔 [N] · [01:00]–[08:00] 不發 · 重排. Pressing 重排 makes it the account's rule: what is waiting is
// laid out N apart in the order it was written, and every 加入排程 after that goes N after the last one, never in the quiet hours.
const GAPS = [30, 60, 120, 180, 240, 360, 480, 720];
const LEAD_MS = 5 * 60_000;
const gapLabel = (m: number) => (m < 60 ? `${m} 分鐘` : `${m / 60} 小時`);
const toMinutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const formatTime = (ms: number) => new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
const firstLine = (text: string) => text.split('\n').find(l => l.trim())?.trim() || '（沒有文字）';

interface Plan { gap: number; quietStart: number; quietEnd: number }

export function RespaceControl({ account, posts }: { account: Account; posts: Post[] }) {
  const { reload, setNotice } = useDashboard();
  const [gap, setGap] = useState(account.queue_gap || 180);
  const [quietFrom, setQuietFrom] = useState(formatMinutes(account.quiet_start ?? DEFAULT_QUIET.start));
  const [quietTo, setQuietTo] = useState(formatMinutes(account.quiet_end ?? DEFAULT_QUIET.end));
  const [asking, setAsking] = useState(false);
  const options = GAPS.includes(gap) ? GAPS : [...GAPS, gap].sort((a, b) => a - b);
  const waiting = posts.filter(p => p.status === 'scheduled' && !isSending(p));

  const run = async (plan: Plan): Promise<string> => {
    const res = await fetch('/api/compose/respace', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: account.id, gapMinutes: plan.gap, quietStart: plan.quietStart, quietEnd: plan.quietEnd }),
    });
    const data = await res.json().catch(() => ({}));
    void reload();
    if (!res.ok) return data.error || '重排失敗';
    setNotice('');
    return '';
  };

  return (
    <div className="respace">
      <span>每隔</span>
      <select value={gap} onChange={e => setGap(Number(e.target.value))} aria-label="間隔">
        {options.map(m => <option key={m} value={m}>{gapLabel(m)}</option>)}
      </select>
      <span className="respace__sep">·</span>
      <input type="time" value={quietFrom} onChange={e => setQuietFrom(e.target.value)} aria-label="幾點開始不發" />
      <span>–</span>
      <input type="time" value={quietTo} onChange={e => setQuietTo(e.target.value)} aria-label="幾點恢復發文" />
      <span>不發</span>
      <button type="button" className="post-pill" disabled={!quietFrom || !quietTo} onClick={() => setAsking(true)}>重排</button>
      {asking && (
        <RespaceConfirm posts={waiting} plan={{ gap, quietStart: toMinutes(quietFrom), quietEnd: toMinutes(quietTo) }}
          quietText={quietFrom === quietTo ? '半夜也發' : `${quietFrom}–${quietTo} 不發`} onRun={run} onClose={() => setAsking(false)} />
      )}
    </div>
  );
}

/** Same layout the server does (lib/slots.ts reflowQueue, byWritten): written order, from the earliest time, N apart. */
function preview(posts: Post[], plan: Plan): { post: Post; at: number }[] {
  if (posts.length === 0) return [];
  const line = [...posts].sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0) || a.id - b.id);
  const first = Math.max(Math.min(...posts.map(p => p.scheduled_at)), Date.now() + LEAD_MS);
  const times = layoutByGap(first, line.length, plan.gap, plan.quietStart, plan.quietEnd);
  return line.map((post, i) => ({ post, at: times[i] }));
}

function RespaceConfirm({ posts, plan, quietText, onRun, onClose }: {
  posts: Post[]; plan: Plan; quietText: string; onRun: (plan: Plan) => Promise<string>; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rows = preview(posts, plan);
  const go = async () => {
    setBusy(true);
    const problem = await onRun(plan);
    setBusy(false);
    if (problem) setError(problem); else onClose();
  };
  return (
    <div className="cross-overlay" role="dialog" aria-modal="true" aria-label="重排" onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="cross-box respace-box">
        <header><h2>每隔 {gapLabel(plan.gap)}發一篇</h2><button type="button" aria-label="關閉" onClick={onClose} disabled={busy}><X className="h-4 w-4" /></button></header>
        <p className="respace-box__rule">{quietText}。之後加入排程的，接在最後一篇後面。</p>
        {rows.length > 0 ? (
          <>
            <p className="respace-box__label">排程中的 {rows.length} 篇照寫的先後排成：</p>
            <ol className="respace-box__list">
              {rows.map(({ post, at }) => (
                <li key={post.id}><time>{formatTime(at)}</time><span>{firstLine(post.text)}</span></li>
              ))}
            </ol>
          </>
        ) : <p className="respace-box__label">現在沒有排程中的貼文。</p>}
        {error && <p className="cross-error">{error}</p>}
        <footer>
          <button type="button" className="cross-cancel" onClick={onClose} disabled={busy}>取消</button>
          <button type="button" className="cross-go" onClick={() => void go()} disabled={busy}>{busy ? '重排中…' : '重排'}</button>
        </footer>
      </div>
    </div>
  );
}
