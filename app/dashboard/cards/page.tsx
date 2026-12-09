'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { CardEditor } from './card-editor';

// 圖卡: X posts the XCard userscript sent over. AI writes them up as a carousel; check, fix, and put it in the queue.

export interface CardRow { id: number; source_url: string; author: string; title: string; status: 'new' | 'writing' | 'ready' | 'error'; error: string; created_at: number }

const STATUS: Record<CardRow['status'], string> = { new: '等 AI', writing: 'AI 寫中…', ready: '', error: '沒寫成' };
const formatDay = (ms: number) => new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));

export default function CardsPage() {
  const [cards, setCards] = useState<CardRow[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [token, setToken] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/cards').catch(() => null);
    if (!res?.ok) { setError('讀不到圖卡，重新整理看看'); return; }
    const data = await res.json();
    setCards([...(data.cards || [])]);
  }, []);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);
  // keep the list fresh while AI is writing something
  const busy = cards?.some(c => c.status === 'writing' || c.status === 'new');
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => { void load(); }, 4000);
    return () => clearInterval(t);
  }, [busy, load]);

  const showToken = async () => {
    const res = await fetch('/api/cards/token').catch(() => null);
    const data = res?.ok ? await res.json() : null;
    if (!data?.token) { setError('拿不到連線碼，等一下再試'); return; }
    setToken(data.token);
    void navigator.clipboard?.writeText(data.token).then(() => setCopied(true)).catch(() => {});
  };

  const remove = async (id: number) => {
    await fetch(`/api/cards?id=${id}`, { method: 'DELETE' }).catch(() => null);
    setOpen(null);
    void load();
  };

  return (
    <div className="p-6">
      <div className="posts-head"><h1 className="posts-head__title">圖卡</h1></div>
      <p className="ar-hint mb-2">在 X 看到好文，按貼文下面的「PooPi」，就會送到這裡。AI 會寫好中文、解讀和文案，你看過改一改就能排進去。</p>
      <p className="ar-hint mb-4">
        第一次用要給腳本連線碼：
        <button type="button" className="post-pill ml-1" onClick={() => { void showToken(); }}><Copy className="h-3.5 w-3.5" />{copied ? '已複製連線碼' : '複製連線碼'}</button>
        {token && <span className="ml-2 text-xs text-gray-500">按 PooPi 時腳本會問，貼上就好</span>}
      </p>
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
      {cards === null && <p className="text-sm text-gray-500">載入中…</p>}
      {cards?.length === 0 && <p className="text-sm text-gray-400">還沒有圖卡。</p>}
      <div className="bg-white">
        {cards?.map(c => (
          <div key={c.id} className="post-row">
            <button type="button" className="cards-row" onClick={() => setOpen(open === c.id ? null : c.id)}>
              <b>{c.author}</b>
              <span className="cards-row__title">{c.title || '（還沒有標題）'}</span>
              {STATUS[c.status] && <span className={c.status === 'error' ? 'cards-row__bad' : 'cards-row__wait'}>{STATUS[c.status]}</span>}
              <span className="cards-row__day">{formatDay(c.created_at)}</span>
            </button>
            {open === c.id && <CardEditor id={c.id} sourceUrl={c.source_url} status={c.status} error={c.error} onChanged={load} onRemove={() => remove(c.id)} />}
          </div>
        ))}
      </div>
    </div>
  );
}
