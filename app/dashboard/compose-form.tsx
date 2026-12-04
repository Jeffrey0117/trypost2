'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';

export interface AccountOption { id: number; username: string }

const MAX = 500;

function toLocalInput(ms: number): string {
  const d = new Date(ms - new Date().getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

export function ComposeForm({ accounts, onDone }: { accounts: AccountOption[]; onDone: (message: string) => void }) {
  const [selected, setSelected] = useState<number[]>(accounts.length === 1 ? [accounts[0].id] : []);
  const [text, setText] = useState('');
  const [when, setWhen] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const length = [...text].length;

  const toggle = (id: number) => setSelected(current => current.includes(id) ? current.filter(v => v !== id) : [...current, id]);

  const submit = async () => {
    setError('');
    const scheduledAt = when ? new Date(when).getTime() : null;
    setBusy(true);
    const res = await fetch('/api/compose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountIds: selected, text, scheduledAt }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data.error || '送出失敗'); return; }
    const failed = (data.posts || []).filter((p: { status: string }) => p.status === 'failed' || p.status === 'unknown');
    if (failed.length) { setError(failed[0].error || '發文失敗'); onDone(''); return; }
    setText('');
    setWhen('');
    onDone(scheduledAt ? '已排程' : '已發出');
  };

  const canSubmit = selected.length > 0 && text.trim().length > 0 && length <= MAX && !busy;

  return (
    <section className="bg-white p-5">
      <div className="flex flex-wrap gap-2">
        {accounts.map(account => (
          <button key={account.id} type="button" onClick={() => toggle(account.id)} aria-pressed={selected.includes(account.id)}
            className={`compose-chip ${selected.includes(account.id) ? 'compose-chip--on' : ''}`}>@{account.username}</button>
        ))}
      </div>
      <textarea value={text} onChange={e => setText(e.target.value)} placeholder="想說什麼？" rows={6} className="mt-4 w-full" aria-label="貼文內容" />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className={`text-xs ${length > MAX ? 'text-red-700' : 'text-gray-500'}`}>{length} / {MAX}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <input type="datetime-local" value={when} min={toLocalInput(Date.now())} onChange={e => setWhen(e.target.value)} aria-label="排程時間（留空就是立即發）" className="text-sm" />
          {when && <button type="button" onClick={() => setWhen('')} className="px-3 py-2 text-sm">改成立即發</button>}
          <button type="button" disabled={!canSubmit} onClick={() => void submit()} className="flex items-center gap-2 bg-black px-4 py-2 text-sm">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}{when ? '排程' : '立即發出'}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}
