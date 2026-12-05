'use client';

import { useEffect, useState } from 'react';
import { Check, ExternalLink, Repeat2, X } from 'lucide-react';
import { PLATFORM_NAME, useDashboard, type Account, type Post } from './dashboard-context';
import { ChannelAvatar } from './channel-avatar';
import { counterpartOf, newJob } from './cross-post';
import { CrossConfirm } from './cross-confirm';

// After "post now": a small popup that follows each post until it is out (or failed).
// Meta gives no real progress, so the bar is an estimate that eases toward 95% and jumps to 100% when done.
// A post that went out offers "也發到 Threads / IG" (same-name account on the other side); that one joins this popup.
const EXPECTED_MS = { text: 5_000, image: 20_000, video: 90_000 };
const HINT = { text: '', image: 'Meta 在處理圖片', video: 'Meta 在處理影片，通常一兩分鐘' };

const done = (p: Post | undefined) => p !== undefined && (p.status === 'posted' || p.status === 'failed' || p.status === 'unknown');

export function SendProgress() {
  const { sendJob, setSendJob, posts, accounts, openComposer } = useDashboard();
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
  const again = () => {
    const ids = [...new Set(items.map(p => p?.account_id).filter((v): v is number => typeof v === 'number'))];
    closeAll();
    openComposer(null, ids);
  };

  // 確認視窗送出後: 新的那篇加進這個彈窗一起看進度
  const onCrossSent = (sourceId: number, newId: number) => {
    setCrossed(c => [...c, sourceId]);
    setSendJob(newJob([...sendJob.ids, newId], sendJob.kind));
  };

  // Posts that went out and have a same-name account on the other side that isn't in this batch yet.
  const inJob = new Set(items.map(p => p?.account_id));
  const offers = items.flatMap(p => {
    if (!p || p.status !== 'posted' || crossed.includes(p.id)) return [];
    const target = counterpartOf(accounts, p.account_id);
    return target && !inJob.has(target.id) ? [{ post: p, target }] : [];
  });

  return (
    <div className="send-overlay" role="dialog" aria-modal="true" aria-label="發送進度">
      {confirming && <CrossConfirm post={confirming.post} target={confirming.target} onClose={() => setConfirming(null)} onSent={id => onCrossSent(confirming.post.id, id)} />}
      <div className="send-box">
        <header>
          <h2>{allDone ? (failed ? `${failed} 篇沒發成功` : <><Check className="h-4 w-4" />發出去了</>) : '發送中…'}</h2>
          <button type="button" aria-label="關閉" onClick={closeAll}><X className="h-4 w-4" /></button>
        </header>
        <ul className="send-list">
          {sendJob.ids.map((id, i) => {
            const post = items[i];
            const account = accounts?.find(a => a.id === post?.account_id);
            const ok = post?.status === 'posted';
            const bad = post?.status === 'failed' || post?.status === 'unknown';
            return (
              <li key={id}>
                {account && <ChannelAvatar username={account.username} platform={account.platform} size={28} src={account.avatar_url} />}
                <div className="send-row">
                  <div className="send-line">
                    <span className="send-who">{account ? `${PLATFORM_NAME[account.platform]} @${account.username}` : '…'}</span>
                    {ok && <span className="send-ok">已發出</span>}
                    {bad && <span className="send-bad">{post?.status === 'failed' ? '失敗' : '不確定有沒有發出'}</span>}
                    {ok && post?.threads_url && <a className="send-act" href={post.threads_url} target="_blank" rel="noopener noreferrer">看貼文<ExternalLink className="h-3 w-3" /></a>}
                  </div>
                  {!done(post) && <div className="send-bar"><i style={{ width: `${estimate}%` }} /></div>}
                  {post?.error && !ok && <p className="send-error">{post.error}</p>}
                </div>
              </li>
            );
          })}
        </ul>
        {offers.length > 0 && (
          <div className="send-offers">
            {offers.map(({ post, target }) => (
              <button key={post.id} type="button" className="send-act" onClick={() => setConfirming({ post, target })}>
                <Repeat2 className="h-3.5 w-3.5" />也發到 {PLATFORM_NAME[target.platform]} @{target.username}
              </button>
            ))}
          </div>
        )}
        <footer>
          {allDone ? (
            <>
              <button type="button" className="send-again" onClick={again}>再發一篇</button>
              <button type="button" className="send-done" onClick={closeAll}>好</button>
            </>
          ) : <span>{HINT[sendJob.kind]}{HINT[sendJob.kind] && '。'}可以先關掉，背景會繼續發</span>}
        </footer>
      </div>
    </div>
  );
}
