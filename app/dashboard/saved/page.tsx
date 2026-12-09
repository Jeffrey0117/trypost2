'use client';

import { useCallback, useEffect, useState } from 'react';
import { useDashboard, type Post } from '../dashboard-context';
import { SavedCard, type Saved } from './saved-card';

// 收藏: other people's Threads posts worth keeping. Paste a link; it reads the post. Each one gets a note,
// a reply typed ahead (copied and opened in Threads with one tap: the API can't reply there), or becomes an own post.

const handleOf = (url: string) => /\/@([\w.]+)\//.exec(url)?.[1] || '';
const EXCERPT = 120;

export default function SavedPage() {
  const { accounts, copyInComposer } = useDashboard();
  const [saved, setSaved] = useState<Saved[] | null>(null);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/saved').catch(() => null);
    if (!res?.ok) { setError('讀不到收藏，重新整理看看'); return; }
    const data = await res.json();
    setSaved([...(data.saved || [])]);
  }, []);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);

  const add = async (value: string) => {
    if (!value.trim() || busy) return;
    setBusy(true);
    setError('');
    const res = await fetch('/api/saved', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: value }) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) { setError(data.error || '沒存成功，等一下再試'); return; }
    setLink('');
    void load();
  };

  const save = async (id: number, patch: { note?: string; reply?: string }) => {
    const res = await fetch('/api/saved', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...patch }) }).catch(() => null);
    if (!res?.ok) setError('筆記沒存到，再試一次');
  };

  const remove = async (id: number) => {
    await fetch(`/api/saved?id=${id}`, { method: 'DELETE' }).catch(() => null);
    void load();
  };

  // 寫成貼文: your words on top, who said what under it, the link as the first comment.
  const threadsAccount = accounts?.find(a => a.platform === 'threads');
  const writePost = (item: Saved) => {
    if (!threadsAccount) return;
    const excerpt = item.text.length > EXCERPT ? `${item.text.slice(0, EXCERPT)}…` : item.text;
    const quote = `@${handleOf(item.url)}${excerpt ? ` 說：「${excerpt}」` : ''}`;
    const draft: Post = {
      id: 0, account_id: threadsAccount.id, username: threadsAccount.username, platform: 'threads',
      text: `${item.note ? `${item.note}\n\n` : ''}${quote}`, media: [], replies: [item.url],
      scheduled_at: Date.now(), status: 'posted', threads_url: null, error: null, posted_at: null,
    };
    copyInComposer(draft);
  };

  return (
    <div className="p-6">
      <div className="posts-head"><h1 className="posts-head__title">收藏</h1></div>
      <p className="ar-hint mb-4">在 Threads 看到好文：分享 → 複製連結，貼到下面。可以記筆記、先打好要回他的話，或寫成自己的一篇。</p>
      <form className="saved-add" onSubmit={e => { e.preventDefault(); void add(link); }}>
        <input value={link} onChange={e => setLink(e.target.value)} placeholder="貼上 Threads 貼文連結"
          onPaste={e => { const v = e.clipboardData.getData('text'); if (v) { e.preventDefault(); setLink(v); void add(v); } }} />
        <button type="submit" className="bg-black" disabled={busy || !link.trim()}>{busy ? '讀取中…' : '收藏'}</button>
      </form>
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
      {saved === null && <p className="text-sm text-gray-500">載入中…</p>}
      {saved?.length === 0 && <p className="text-sm text-gray-400">還沒有收藏。</p>}
      <div className="bg-white">
        {saved?.map(item => <SavedCard key={item.id} item={item} canPost={!!threadsAccount} onSave={save} onRemove={remove} onWritePost={writePost} />)}
      </div>
    </div>
  );
}
