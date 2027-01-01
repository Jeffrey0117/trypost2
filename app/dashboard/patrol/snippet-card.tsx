'use client';

import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { askConfirm } from '../confirm-dialog';

export interface Snippet { id: number; account_id: number; topic: string; text: string; copies: number; copied_at: number | null }
type Words = { topic: string; text: string };

const day = (ms: number) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric' }).format(new Date(ms));
const SHOW_COPIED_MS = 2000;

/** One sentence: the whole of it is the copy button. How often it went out is shown, so the same one is not pasted everywhere. */
export function SnippetCard({ item, topics, showTopic, onCopy, onSave, onRemove }: {
  item: Snippet;
  topics: string[];
  showTopic: boolean;
  onCopy: () => Promise<boolean>;
  onSave: (words: Words) => Promise<boolean>;
  onRemove: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), SHOW_COPIED_MS);
    return () => clearTimeout(t);
  }, [copied]);

  if (editing) return <SnippetForm topics={topics} start={item} onCancel={() => setEditing(false)} onSave={async v => { if (await onSave(v)) setEditing(false); }} />;
  return (
    <div className="post-row">
      <button type="button" className="patrol__copy" onClick={() => { void onCopy().then(setCopied); }}>
        <span>{item.text}</span>
        <b aria-live="polite">{copied ? <><Check className="h-3.5 w-3.5" />已複製</> : <><Copy className="h-3.5 w-3.5" />複製</>}</b>
      </button>
      <div className="patrol__foot">
        {showTopic && item.topic && <span>{item.topic}</span>}
        {item.copied_at && <span>複製過 {item.copies} 次，上次 {day(item.copied_at)}</span>}
        <button type="button" className="post-link" onClick={() => setEditing(true)}>改</button>
        <button type="button" className="post-link" onClick={() => { void askConfirm(item.text, { title: '刪掉這句？', ok: '刪除', danger: true }).then(yes => { if (yes) void onRemove(); }); }}>刪</button>
      </div>
    </div>
  );
}

export function SnippetForm({ start, topics, onSave, onCancel }: { start: Words; topics: string[]; onSave: (words: Words) => Promise<void>; onCancel: () => void }) {
  const [topic, setTopic] = useState(start.topic);
  const [text, setText] = useState(start.text);
  const [busy, setBusy] = useState(false);
  return (
    <form className="patrol__form" onSubmit={e => { e.preventDefault(); setBusy(true); void onSave({ topic, text }).finally(() => setBusy(false)); }}>
      <input className="saved-field" list="patrol-topics" value={topic} onChange={e => setTopic(e.target.value)} placeholder="什麼時候用，例如：有人問國文" aria-label="分類" maxLength={30} disabled={busy} />
      <datalist id="patrol-topics">{topics.filter(Boolean).map(t => <option key={t} value={t} />)}</datalist>
      <textarea className="saved-field" rows={4} value={text} onChange={e => setText(e.target.value)} placeholder="要複製的那句話，網址也寫在這裡" aria-label="內容" autoFocus disabled={busy} />
      <div className="post-actions">
        <button type="submit" className="bg-black px-4 py-1.5 text-sm" disabled={busy || !text.trim()}>{busy ? '存檔中…' : '存起來'}</button>
        <button type="button" className="post-link" onClick={onCancel}>取消</button>
      </div>
    </form>
  );
}
