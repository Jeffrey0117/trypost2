'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { useDashboard } from '../dashboard-context';
import { SnippetCard, SnippetForm, type Snippet } from './snippet-card';

// 海巡: kept open beside Threads. Pick the account, tap the kind of post in front of you, tap a sentence: it is copied.

const PICKED = 'patrol-account';
const nameOf = (topic: string) => topic || '沒分類';

const send = async (method: string, body: unknown, query = ''): Promise<string> => {
  const res = await fetch(`/api/snippets${query}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (res?.ok) return '';
  const data = res ? await res.json().catch(() => ({})) : {};
  return data.error || '沒存成功，再試一次';
};

export default function PatrolPage() {
  const { accounts } = useDashboard();
  const [snippets, setSnippets] = useState<Snippet[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [topic, setTopic] = useState<string | null>(null); // null = all; '' = without one
  const [find, setFind] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/snippets').catch(() => null);
    if (!res?.ok) { setError('讀不到，重新整理看看'); return; }
    setSnippets([...((await res.json()).snippets || [])]);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => { setPicked(Number(localStorage.getItem(PICKED)) || null); void load(); }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const threads = useMemo(() => (accounts ?? []).filter(a => a.platform === 'threads'), [accounts]);
  // The one used last; otherwise the first that has words.
  const account = threads.find(a => a.id === picked) ?? threads.find(a => snippets?.some(s => s.account_id === a.id)) ?? threads[0];
  const own = (snippets ?? []).filter(s => s.account_id === account?.id);
  const topics = [...new Set(own.map(s => s.topic))];
  const on = topic !== null && topics.includes(topic) ? topic : null;
  const words = find.trim().toLowerCase();
  const shown = own.filter(s => (on === null || s.topic === on) && (!words || `${s.topic}\n${s.text}`.toLowerCase().includes(words)));

  const pick = (id: number) => { setPicked(id); setTopic(null); localStorage.setItem(PICKED, String(id)); };
  const after = (message: string) => { setError(message); if (!message) void load(); return !message; };
  const copy = async (item: Snippet) => {
    try { await navigator.clipboard.writeText(item.text); } catch { setError('複製不了，請自己選取文字'); return false; }
    // Counted here as well: reading the whole list again after every tap could show an older answer last.
    setSnippets(list => list && list.map(s => s.id === item.id ? { ...s, copies: s.copies + 1, copied_at: Date.now() } : s));
    setError(await send('PATCH', { id: item.id, copied: true }));
    return true;
  };

  return (
    <div className="patrol p-6">
      <div className="posts-head">
        <h1 className="posts-head__title">海巡</h1>
        <div className="posts-head__right">
          {threads.length > 1 && (
            <select className="patrol__account" aria-label="用哪個帳號" disabled={adding} value={account?.id ?? ''} onChange={e => pick(Number(e.target.value))}>
              {threads.map(a => <option key={a.id} value={a.id}>@{a.username}</option>)}
            </select>
          )}
          {account && !adding && <button type="button" className="flex items-center gap-1.5 bg-black px-4 py-2 text-sm" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />加一句</button>}
        </div>
      </div>
      <p className="ar-hint mb-4">跟 Threads 並排開著。看到可以回的文，點一句就複製，貼過去前先照他的話改一下。</p>
      {adding && account && (
        <SnippetForm topics={topics} start={{ topic: on ?? '', text: '' }} onCancel={() => setAdding(false)}
          onSave={async v => { const ok = after(await send('POST', { accountId: account.id, ...v })); if (ok) setAdding(false); }} />
      )}
      {own.length > 0 && (
        <div className="patrol__tools">
          <input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="找一句，例如：國文" aria-label="找一句" />
          <div role="group" aria-label="分類">
            <button type="button" className={`lib-chip ${on === null ? 'is-on' : ''}`} aria-pressed={on === null} onClick={() => setTopic(null)}>全部</button>
            {topics.map(t => <button key={t} type="button" className={`lib-chip ${on === t ? 'is-on' : ''}`} aria-pressed={on === t} onClick={() => setTopic(t)}>{nameOf(t)}</button>)}
          </div>
        </div>
      )}
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
      {snippets === null && !error && <p className="text-sm text-gray-500">載入中…</p>}
      {snippets && accounts && !account && <p className="text-sm text-gray-400">還沒有連 Threads 帳號。</p>}
      {snippets && account && own.length === 0 && !adding && <p className="text-sm text-gray-400">@{account.username} 還沒有句子，按「加一句」。</p>}
      {own.length > 0 && shown.length === 0 && <p className="text-sm text-gray-400">沒有符合的句子。</p>}
      <div className="bg-white">
        {shown.map(item => (
          <SnippetCard key={item.id} item={item} topics={topics} showTopic={on === null} onCopy={() => copy(item)}
            onSave={async v => after(await send('PATCH', { id: item.id, ...v }))}
            onRemove={async () => { after(await send('DELETE', {}, `?id=${item.id}`)); }} />
        ))}
      </div>
    </div>
  );
}
