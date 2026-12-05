'use client';

import { useEffect, useState } from 'react';
import { Check, ExternalLink, X } from 'lucide-react';
import { useDashboard, type Account, type Post } from './dashboard-context';
import { ChannelAvatar } from './channel-avatar';
import { counterpartOf, newJob } from './cross-post';
import { CrossButton, CrossConfirm } from './cross-confirm';

// After "post now": a small popup that follows each post until it is out (or failed).
// Meta gives no real progress, so the bar is an estimate that eases toward 95% and jumps to 100% when done.
// A post that went out offers "也發到 Threads / IG" (same-name account on the other side); that one joins this popup.
const EXPECTED_MS = { text: 5_000, image: 20_000, video: 90_000 };
const HINT = { text: '', image: 'Meta 在處理圖片', video: 'Meta 在處理影片，通常一兩分鐘' };

const done = (p: Post | undefined) => p !== undefined && (p.status === 'posted' || p.status === 'failed' || p.status === 'unknown');

export function SendProgress() {
  const { sendJob, setSendJob, posts, accounts } = useDashboard();
  const [now, setNow] = useState(() => Date.now());
  const [crossed, setCrossed] = useState<number[]>([]);
  const [confirming, setConfirming] = useState<{ post: Post; target: Account } | null>(null);

  useEffect(() => {
    if (!sendJob) return;
    const timer = setInterval(() => setNow(Date.now()), 400);
    return () => clearInterval(timer);
  }, [sendJob]);

  if (!sendJob) return null;
  const items = sendJob.ids.map(id => posts.find(p => p.id === id));
  const allDone = items.every(done);
  const elapsed = Math.max(0, now - sendJob.startedAt);
  const estimate = Math.min(95, Math.round(100 * (1 - Math.exp(-elapsed / EXPECTED_MS[sendJob.kind]))));
  const failed = items.filter(p => p?.status === 'failed' || p?.status === 'unknown').length;
  const closeAll = () => { setSendJob(null); setCrossed([]); setConfirming(null); };

  // 確認視窗送出後: 新的那篇加進這個彈窗一起看進度
  const onCrossSent = (sourceId: number, newId: number) => {
    setCrossed(c => [...c, sourceId]);
    setSendJob(newJob([...sendJob.ids, newId], sendJob.kind));
  };

  return (
    <div className="send-overlay" role="dialog" aria-modal="true" aria-label="發送進度">
      {confirming && <CrossConfirm post={confirming.post} target={confirming.target} onClose={() => setConfirming(null)} onSent={id => onCrossSent(confirming.post.id, id)} />}
      <div className="send-box">
        <header>
          <h2>{allDone ? (failed ? `${failed} 篇沒發成功` : '發好了') : '發送中…'}</h2>
          <button type="button" aria-label="關閉" onClick={closeAll}><X className="h-4 w-4" /></button>
        </header>
        <ul>
          {sendJob.ids.map((id, i) => {
            const post = items[i];
            const account = accounts?.find(a => a.id === post?.account_id);
            const pct = done(post) ? 100 : estimate;
            const target = post?.status === 'posted' ? counterpartOf(accounts, post.account_id) : undefined;
            const alreadyThere = target && sendJob.ids.some(other => posts.find(p => p.id === other)?.account_id === target.id);
            return (
              <li key={id}>
                {account && <ChannelAvatar username={account.username} platform={account.platform} size={32} src={account.avatar_url} />}
                <div className="send-row">
                  <p><b>@{post?.username || account?.username || '…'}</b>
                    {post?.status === 'posted' && <span className="send-ok"><Check className="h-3.5 w-3.5" />已發出</span>}
                    {(post?.status === 'failed' || post?.status === 'unknown') && <span className="send-bad">{post.status === 'failed' ? '失敗' : '不確定有沒有發出'}</span>}
                  </p>
                  <div className={`send-bar ${post?.status === 'posted' ? 'is-ok' : done(post) ? 'is-bad' : ''}`}><i style={{ width: `${pct}%` }} /></div>
                  {post?.error && post.status !== 'posted' && <p className="send-error">{post.error}</p>}
                  <div className="send-links">
                    {post?.status === 'posted' && post.threads_url && <a href={post.threads_url} target="_blank" rel="noopener noreferrer">看貼文<ExternalLink className="h-3 w-3" /></a>}
                    {post && target && !alreadyThere && !crossed.includes(post.id) && (
                      <CrossButton post={post} target={target} onClick={(p, t) => setConfirming({ post: p, target: t })} />
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <footer>
          {allDone
            ? <button type="button" className="send-done" onClick={closeAll}>好</button>
            : <span>{HINT[sendJob.kind]}{HINT[sendJob.kind] && '。'}可以先關掉，背景會繼續發</span>}
        </footer>
      </div>
    </div>
  );
}
