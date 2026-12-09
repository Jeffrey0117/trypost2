'use client';

import { useState } from 'react';
import { ArrowUpRight, PenLine, Reply } from 'lucide-react';
import { askConfirm } from '../confirm-dialog';

export interface Saved { id: number; url: string; author: string; text: string; note: string; reply_draft: string; created_at: number }

const formatDay = (ms: number) => new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric' }).format(new Date(ms));

/** One kept post: who and what, your note, the reply you typed ahead, and what to do with it. */
export function SavedCard({ item, canPost, onSave, onRemove, onWritePost }: {
  item: Saved;
  canPost: boolean;
  onSave: (id: number, patch: { note?: string; reply?: string }) => Promise<void>;
  onRemove: (id: number) => Promise<void>;
  onWritePost: (item: Saved) => void;
}) {
  const [note, setNote] = useState(item.note);
  const [reply, setReply] = useState(item.reply_draft);
  const [copied, setCopied] = useState(false);

  // Copy first (still inside the tap), then the link opens the post in the Threads app: long-press, paste, send.
  const copyReply = () => {
    if (!reply.trim()) return;
    void navigator.clipboard?.writeText(reply).then(() => setCopied(true)).catch(() => {});
  };

  return (
    <div className="post-row">
      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
        <b className="text-gray-800">{item.author}</b>
        <span>·</span>
        <span>收藏於 {formatDay(item.created_at)}</span>
      </div>
      {item.text ? <p className="mt-2 whitespace-pre-wrap text-sm">{item.text}</p> : <p className="mt-2 text-sm text-gray-400">讀不到內文，點「看原文」</p>}
      <textarea className="saved-field" rows={2} value={note} placeholder="筆記：學到什麼、想反駁什麼"
        onChange={e => setNote(e.target.value)} onBlur={() => { if (note !== item.note) void onSave(item.id, { note }); }} />
      <textarea className="saved-field" rows={2} value={reply} placeholder="先打好要回他的話"
        onChange={e => { setReply(e.target.value); setCopied(false); }} onBlur={() => { if (reply !== item.reply_draft) void onSave(item.id, { reply }); }} />
      <div className="post-actions">
        <a href={item.url} target="_blank" rel="noopener noreferrer" className="post-pill"><ArrowUpRight className="h-3.5 w-3.5" />看原文</a>
        {reply.trim() && <a href={item.url} target="_blank" rel="noopener noreferrer" className="post-pill" title="複製你打好的回應，再打開這篇，貼上就能送出" onClick={copyReply}><Reply className="h-3.5 w-3.5" />{copied ? '已複製，去貼上' : '複製回應並打開'}</a>}
        {canPost && <button type="button" className="post-pill" title="開一篇新的：你的話加上引用，原文連結放第一則留言" onClick={() => onWritePost({ ...item, note })}><PenLine className="h-3.5 w-3.5" />寫成貼文</button>}
        <button type="button" className="post-link" onClick={() => { void askConfirm('只是從收藏拿掉，原文不受影響。', { title: '移除這篇收藏？', ok: '移除', danger: true }).then(yes => { if (yes) void onRemove(item.id); }); }}>移除</button>
      </div>
    </div>
  );
}
