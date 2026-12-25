'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Loader2, Repeat2, X } from 'lucide-react';
import { uploadWithProgress } from './upload';
import { PLATFORM_NAME, useDashboard, type Account, type Post } from './dashboard-context';
import { ChannelAvatar } from './channel-avatar';
import { MediaThumb } from './media-thumb';
import { crossLabel, jobKind, newJob, requestCrossPost } from './cross-post';

// "也發到 Threads / IG" asks first: which account, the text and media that will go out, then GO.
// Mirrors the server's checks (lib/manual-posts.ts crossPost) so obvious problems show before you press.
const LIMIT = { threads: 500, instagram: 2200, youtube: 5000, dcard: 10_000 };

export function CrossButton({ post, target, onClick }: { post: Post; target: Account; onClick: (post: Post, target: Account) => void }) {
  return (
    <button type="button" className="post-pill" title={`發到 @${target.username}`} onClick={() => onClick(post, target)}>
      <Repeat2 className="h-3.5 w-3.5" />{crossLabel(target)}
    </button>
  );
}

export function CrossConfirm({ post, target, onClose, onSent }: { post: Post; target: Account; onClose: () => void; onSent?: (newId: number) => void }) {
  const { setSendJob, reload } = useDashboard();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A text-only post going to IG: add pictures or a video right here (paste, drop or pick).
  const [added, setAdded] = useState<string[]>([]);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const canAdd = post.media.length === 0;
  const media = post.media.length ? post.media : added;
  // The words can be changed for this copy only (the original post stays as it is).
  const [text, setText] = useState(post.text);
  const length = [...text].length;
  const problem = target.platform === 'instagram' && media.length === 0 ? (canAdd ? 'IG 一定要有圖片或影片：直接貼上、拖進來，或按下面加' : 'IG 一定要有圖片或影片')
    : length > LIMIT[target.platform] ? `${PLATFORM_NAME[target.platform]} 最多 ${LIMIT[target.platform]} 字，這篇有 ${length} 字` : '';

  const upload = async (files: File[]) => {
    const picked = files.filter(f => f.type.startsWith('image/') || f.type.startsWith('video/'));
    const hasVideo = [...added].some(n => n.endsWith('.mp4')) || picked.some(f => f.type.startsWith('video/'));
    if (picked.filter(f => f.type.startsWith('video/')).length > 1) { setError('一篇只能有一支影片'); return; }
    if (hasVideo && added.length + picked.length > 2) { setError('影片旁邊只能再放一張圖（當封面）'); return; }
    if (added.length + picked.length > 10) { setError('IG 一篇最多 10 張圖'); return; }
    setError('');
    for (const file of picked) {
      setUploading(n => n + 1);
      const { ok, data } = await uploadWithProgress(file, () => undefined);
      setUploading(n => n - 1);
      if (!ok || !data.name) { setError(data.error || '上傳失敗'); continue; }
      setAdded(list => [...list, data.name as string]);
    }
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (!canAdd) return;
    const files = [...e.clipboardData.files];
    if (files.length) { e.preventDefault(); void upload(files); }
  };
  const onDrop = (e: React.DragEvent) => { e.preventDefault(); setDragging(false); if (canAdd) void upload([...e.dataTransfer.files]); };

  const go = async () => {
    setBusy(true);
    setError('');
    const made = await requestCrossPost(post.id, canAdd ? added : [], text);
    setBusy(false);
    if ('error' in made) { setError(made.error); return; }
    if (onSent) onSent(made.id); else setSendJob(newJob([made.id], jobKind(post)));
    void reload();
    onClose();
  };

  return (
    <div className="cross-overlay" role="dialog" aria-modal="true" aria-label="也發到另一個平台" onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}
      onPaste={onPaste} onDragOver={e => { if (canAdd && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); setDragging(true); } }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
      <div className="cross-box">
        <header><h2>{crossLabel(target)}？</h2><button type="button" aria-label="關閉" onClick={onClose} disabled={busy}><X className="h-4 w-4" /></button></header>
        <div className="cross-to">
          <ChannelAvatar username={target.username} platform={target.platform} size={36} src={target.avatar_url} />
          <div><b>@{target.username}</b><small>{PLATFORM_NAME[target.platform]} · 現在發</small></div>
        </div>
        <div className="cross-preview">
          <textarea className="cross-text" value={text} onChange={e => setText(e.target.value)} rows={Math.min(14, Math.max(4, text.split('\n').length + 1))} placeholder="（沒有文字）" aria-label="要發的文字" />
          {media.length > 0 && (
            <div className="compose-images">
              {media.map(name => (
                <div key={name} className="compose-thumb compose-thumb--small">
                  <MediaThumb name={name} />
                  {canAdd && <button type="button" aria-label="移除" onClick={() => setAdded(list => list.filter(n => n !== name))}><X className="h-3 w-3" /></button>}
                </div>
              ))}
            </div>
          )}
        </div>
        {canAdd && (
          <div className={`cross-add${dragging ? ' is-dragging' : ''}`}>
            <button type="button" onClick={() => fileInput.current?.click()} disabled={busy}>
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}{uploading ? '上傳中…' : '加圖片 / 影片'}
            </button>
            <span>也可以直接 Ctrl+V 貼上，或拖進這個視窗</span>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,video/mp4,video/quicktime" multiple hidden onChange={e => { void upload([...(e.target.files || [])]); e.target.value = ''; }} />
          </div>
        )}
        {(problem || error) && <p className="cross-error">{error || problem}</p>}
        <footer>
          <button type="button" className="cross-cancel" onClick={onClose} disabled={busy}>取消</button>
          <button type="button" className="cross-go" onClick={() => void go()} disabled={busy || uploading > 0 || !!problem}>{busy ? '送出中…' : `確定，發到 ${PLATFORM_NAME[target.platform]}`}</button>
        </footer>
      </div>
    </div>
  );
}
