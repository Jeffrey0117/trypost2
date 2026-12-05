'use client';

import { useState } from 'react';
import { Repeat2, X } from 'lucide-react';
import { PLATFORM_NAME, useDashboard, type Account, type Post } from './dashboard-context';
import { ChannelAvatar } from './channel-avatar';
import { MediaThumb } from './media-thumb';
import { crossLabel, jobKind, newJob, requestCrossPost } from './cross-post';

// "也發到 Threads / IG" asks first: which account, the text and media that will go out, then GO.
// Mirrors the server's checks (lib/manual-posts.ts crossPost) so obvious problems show before you press.
const LIMIT = { threads: 500, instagram: 2200 };

export function CrossButton({ post, target, onClick }: { post: Post; target: Account; onClick: (post: Post, target: Account) => void }) {
  return (
    <button type="button" className="cross-btn" onClick={() => onClick(post, target)}>
      <Repeat2 className="h-3.5 w-3.5" />{crossLabel(target)}<ChannelAvatar username={target.username} platform={target.platform} size={18} src={target.avatar_url} />@{target.username}
    </button>
  );
}

export function CrossConfirm({ post, target, onClose, onSent }: { post: Post; target: Account; onClose: () => void; onSent?: (newId: number) => void }) {
  const { setSendJob, reload } = useDashboard();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const length = [...post.text].length;
  const problem = target.platform === 'instagram' && post.media.length === 0 ? 'IG 一定要有圖片或影片，這篇只有文字，發不過去'
    : length > LIMIT[target.platform] ? `${PLATFORM_NAME[target.platform]} 最多 ${LIMIT[target.platform]} 字，這篇有 ${length} 字` : '';

  const go = async () => {
    setBusy(true);
    setError('');
    const made = await requestCrossPost(post.id);
    setBusy(false);
    if ('error' in made) { setError(made.error); return; }
    if (onSent) onSent(made.id); else setSendJob(newJob([made.id], jobKind(post)));
    void reload();
    onClose();
  };

  return (
    <div className="cross-overlay" role="dialog" aria-modal="true" aria-label="也發到另一個平台" onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="cross-box">
        <header><h2>{crossLabel(target)}？</h2><button type="button" aria-label="關閉" onClick={onClose} disabled={busy}><X className="h-4 w-4" /></button></header>
        <div className="cross-to">
          <ChannelAvatar username={target.username} platform={target.platform} size={36} src={target.avatar_url} />
          <div><b>@{target.username}</b><small>{PLATFORM_NAME[target.platform]} · 現在發</small></div>
        </div>
        <div className="cross-preview">
          {post.text ? <p>{post.text}</p> : <p className="cross-muted">（沒有文字）</p>}
          {post.media.length > 0 && (
            <div className="compose-images">
              {post.media.map(name => <div key={name} className="compose-thumb compose-thumb--small"><MediaThumb name={name} /></div>)}
            </div>
          )}
        </div>
        {(problem || error) && <p className="cross-error">{error || problem}</p>}
        <footer>
          <button type="button" className="cross-cancel" onClick={onClose} disabled={busy}>取消</button>
          <button type="button" className="cross-go" onClick={() => void go()} disabled={busy || !!problem}>{busy ? '送出中…' : `確定，發到 ${PLATFORM_NAME[target.platform]}`}</button>
        </footer>
      </div>
    </div>
  );
}
