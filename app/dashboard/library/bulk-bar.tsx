'use client';

import { useState } from 'react';
import { askConfirm } from '../confirm-dialog';
import { PLATFORM_NAME, type Account } from '../dashboard-context';
import { today, type ItemPatch, type Term } from './client';

/** 批次改: what can be done with the ticked posts. */
export function BulkBar({ count, total, terms, accounts, busy, onPatch, onRecall, onDelete, onAll, onClear }: {
  count: number; total: number; terms: Term[]; accounts: Account[]; busy: boolean;
  onPatch: (patch: ItemPatch) => void; onRecall: () => void; onDelete: () => void; onAll: () => void; onClear: () => void;
}) {
  const [field, setField] = useState('');
  const choices = (kind: Term['kind']) => terms.filter(t => t.kind === kind).map(t => [t.name, t.name] as [string, string]);
  const NONE: [string, string] = ['', '（拿掉）'];
  // what can be changed → its choices, and the change a choice makes
  const fields: Record<string, { label: string; options: [string, string][]; patch: (v: string) => ItemPatch }> = {
    status: { label: '狀態', options: [['ready', '可發'], ['hold', '暫停']], patch: status => ({ status }) },
    topic: { label: '主題', options: [...choices('topic'), NONE], patch: topic => ({ topic }) },
    add: { label: '加策略', options: choices('strategy'), patch: s => ({ addStrategies: [s] }) },
    remove: { label: '拿掉策略', options: choices('strategy'), patch: s => ({ removeStrategies: [s] }) },
    series: { label: '系列', options: [...choices('series'), NONE], patch: series => (series ? { series } : { series, seriesNumber: null }) },
    type: { label: '類型', options: [['evergreen', '常青'], ['timely', '時效']], patch: contentType => ({ contentType }) },
    verified: { label: '查證', options: [[today(), '今天查過了'], ['', '還沒查']], patch: verifiedAt => ({ verifiedAt }) },
    account: { label: '帳號', options: accounts.map(a => [String(a.id), `${PLATFORM_NAME[a.platform]} @${a.username}`]), patch: id => ({ accountId: Number(id) }) },
  };
  const chosen = fields[field];
  const remove = async () => {
    if (await askConfirm(`刪掉選取的 ${count} 篇？已經進佇列或發過的不會刪。刪了救不回來。`, { ok: '刪除', danger: true })) onDelete();
  };
  return (
    <div className="lib-bulk" role="toolbar" aria-label="批次動作">
      <b>已選 {count} 篇</b>
      {count < total && <button type="button" className="lib-link" onClick={onAll}>選全部 {total} 篇</button>}
      <button type="button" className="lib-link" onClick={onClear}>取消選取</button>
      <span className="lib-bulk__set">
        <select value={field} aria-label="要改什麼" disabled={busy} onChange={e => setField(e.target.value)}>
          <option value="">改…</option>
          {Object.entries(fields).map(([key, f]) => <option key={key} value={key}>{f.label}</option>)}
        </select>
        {chosen && (
          <select key={field} defaultValue="?" aria-label={chosen.label} disabled={busy} onChange={e => { onPatch(chosen.patch(e.target.value)); setField(''); }}>
            <option value="?" disabled>選{chosen.label}</option>
            {chosen.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        )}
      </span>
      <button type="button" disabled={busy} title="還沒發的（或發失敗的）離開佇列，回到庫裡暫停" onClick={onRecall}>收回庫裡</button>
      <button type="button" disabled={busy} className="lib-danger" onClick={() => void remove()}>刪除</button>
    </div>
  );
}
