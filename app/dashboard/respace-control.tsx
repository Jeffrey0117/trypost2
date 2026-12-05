'use client';

import { useState } from 'react';
import { isSending, useDashboard, type Account, type Post } from './dashboard-context';
import { DEFAULT_QUIET, formatMinutes } from '@/lib/slot-times';

// 排程中 header: 每隔 [N] · [01:00]–[08:00] 不發 · 重排. Pressing 重排 makes it the account's rule: what is waiting is
// laid out N apart in its order, and every 加入排程 after that goes N after the last one, never in the quiet hours.
const GAPS = [30, 60, 120, 180, 240, 360, 480, 720];
const gapLabel = (m: number) => (m < 60 ? `${m} 分鐘` : `${m / 60} 小時`);
const toMinutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

export function RespaceControl({ account, posts }: { account: Account; posts: Post[] }) {
  const { reload, setNotice } = useDashboard();
  const [gap, setGap] = useState(account.queue_gap || 180);
  const [quietFrom, setQuietFrom] = useState(formatMinutes(account.quiet_start ?? DEFAULT_QUIET.start));
  const [quietTo, setQuietTo] = useState(formatMinutes(account.quiet_end ?? DEFAULT_QUIET.end));
  const [busy, setBusy] = useState(false);
  const waiting = posts.filter(p => p.status === 'scheduled' && !isSending(p)).length;
  const options = GAPS.includes(gap) ? GAPS : [...GAPS, gap].sort((a, b) => a - b);

  const run = async () => {
    const quiet = quietFrom === quietTo ? '，半夜也發' : `，${quietFrom}–${quietTo} 不發`;
    const moving = waiting ? `排程中的 ${waiting} 篇照順序重排，` : '';
    if (!confirm(`這個帳號改成每隔 ${gapLabel(gap)}發一篇${quiet}。${moving}之後加入排程的接在最後一篇後面？`)) return;
    setBusy(true);
    const res = await fetch('/api/compose/respace', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: account.id, gapMinutes: gap, quietStart: toMinutes(quietFrom), quietEnd: toMinutes(quietTo) }),
    });
    const data = await res.json().catch(() => ({}));
    setNotice(res.ok ? '' : data.error || '重排失敗');
    setBusy(false);
    void reload();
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
      <button type="button" className="post-pill" disabled={busy || !quietFrom || !quietTo} onClick={() => void run()}>重排</button>
    </div>
  );
}
