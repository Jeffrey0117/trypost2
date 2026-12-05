'use client';

import { useState } from 'react';
import { Minus, Pencil, Plus } from 'lucide-react';
import { useDashboard, type Account } from './dashboard-context';
import { DEFAULT_QUIET, formatMinutes, MAX_SLOTS, parseSlots, spreadSlots } from '@/lib/slot-times';

// 一天幾篇、幾點 for one account. 「加入排程」 puts each new post into the next of these times,
// behind what is already queued. Changing the count spreads the times evenly; then adjust any of them.
// When the account runs 每隔 N (set from 排程中「重排」), the card says so; saving daily times here switches back.
export function SlotSetting({ account }: { account: Account }) {
  const { reload, setNotice } = useDashboard();
  const saved = parseSlots(account.post_slots || '').map(formatMinutes);
  const [editing, setEditing] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    const res = await fetch('/api/accounts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: account.id, slots: editing }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setNotice(data.error || '存不起來'); return; }
    setEditing(null);
    setNotice(data.moved ? `排隊中的 ${data.moved} 篇已照新時段重排` : '');
    void reload();
  };

  const gap = account.queue_gap || 0;
  if (!editing) {
    const qs = account.quiet_start ?? DEFAULT_QUIET.start, qe = account.quiet_end ?? DEFAULT_QUIET.end;
    return (
      <div className="slot-set">
        {gap > 0
          ? <div><b>每隔 {gap < 60 ? `${gap} 分鐘` : `${gap / 60} 小時`}</b><span>{qs === qe ? '半夜也發' : `${formatMinutes(qs)}–${formatMinutes(qe)} 不發`}</span></div>
          : <div><b>每天 {saved.length} 篇</b><span>{saved.join('、')}</span></div>}
        <button type="button" className="post-pill" onClick={() => setEditing(saved)}><Pencil className="h-3.5 w-3.5" />修改</button>
      </div>
    );
  }

  const count = editing.length;
  const setCount = (n: number) => setEditing(spreadSlots(n));
  return (
    <div className="slot-set slot-set--edit">
      <div className="slot-set__count">
        <span>一天</span>
        <button type="button" aria-label="少一篇" disabled={count <= 1} onClick={() => setCount(count - 1)}><Minus className="h-3.5 w-3.5" /></button>
        <b>{count}</b>
        <button type="button" aria-label="多一篇" disabled={count >= MAX_SLOTS} onClick={() => setCount(count + 1)}><Plus className="h-3.5 w-3.5" /></button>
        <span>篇</span>
      </div>
      <div className="slot-set__times">
        {editing.map((t, i) => (
          <input key={i} type="time" value={t} aria-label={`第 ${i + 1} 篇幾點`} onChange={e => setEditing(editing.map((v, j) => j === i ? e.target.value : v))} />
        ))}
      </div>
      {gap > 0 && <p className="slot-set__note">存了就改回每天固定時間，排隊的文照這些時間重排</p>}
      <div className="slot-set__actions">
        <button type="button" className="post-link" onClick={() => setEditing(null)} disabled={busy}>取消</button>
        <button type="button" className="slot-set__save" onClick={() => void save()} disabled={busy}>{busy ? '存…' : '存'}</button>
      </div>
    </div>
  );
}
