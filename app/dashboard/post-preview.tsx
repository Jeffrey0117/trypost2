'use client';

import { useState } from 'react';
import { PLATFORM_NAME, type Account, type Platform } from './dashboard-context';
import { ChannelAvatar } from './channel-avatar';

// Live preview per network, like TryPost's right-hand panel. One card per platform picked.
export function PostPreview({ accounts, text, images }: { accounts: Account[]; text: string; images: string[] }) {
  const byPlatform = (['threads', 'instagram'] as Platform[])
    .map(platform => accounts.find(a => a.platform === platform))
    .filter((a): a is Account => Boolean(a));
  const [tab, setTab] = useState<Platform | null>(null);
  const shown = byPlatform.find(a => a.platform === tab) ?? byPlatform[0];

  if (!shown) return <p className="preview-empty">選了帳號後，這裡會顯示貼出去的樣子</p>;
  return (
    <div className="preview">
      {byPlatform.length > 1 && (
        <div className="compose-segment preview__tabs" role="tablist">
          {byPlatform.map(a => (
            <button key={a.platform} type="button" role="tab" aria-selected={shown.platform === a.platform} className={shown.platform === a.platform ? 'is-on' : ''} onClick={() => setTab(a.platform)}>
              {PLATFORM_NAME[a.platform]}
            </button>
          ))}
        </div>
      )}
      {shown.platform === 'instagram' ? <InstagramCard account={shown} text={text} images={images} /> : <ThreadsCard account={shown} text={text} images={images} />}
    </div>
  );
}

function ThreadsCard({ account, text, images }: { account: Account; text: string; images: string[] }) {
  return (
    <article className="preview-card preview-card--threads">
      <ChannelAvatar username={account.username} platform="threads" size={36} src={account.avatar_url} />
      <div className="min-w-0 flex-1">
        <p className="preview-card__name">{account.username} <span>剛剛</span></p>
        {text ? <p className="preview-card__text">{text}</p> : <p className="preview-card__placeholder">內容會出現在這裡</p>}
        {images.length > 0 && (
          <div className="preview-threads-images">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {images.map(name => <img key={name} src={`/api/media/${name}`} alt="" />)}
          </div>
        )}
      </div>
    </article>
  );
}

function InstagramCard({ account, text, images }: { account: Account; text: string; images: string[] }) {
  return (
    <article className="preview-card preview-card--ig">
      <header><ChannelAvatar username={account.username} platform="instagram" size={30} src={account.avatar_url} /><b>{account.username}</b></header>
      <div className="preview-ig-image">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {images[0] ? <img src={`/api/media/${images[0]}`} alt="" /> : <span>Instagram 要放圖</span>}
        {images.length > 1 && <span className="preview-ig-count">1/{images.length}</span>}
      </div>
      {images.length > 1 && <div className="preview-ig-dots">{images.map((name, i) => <i key={name} className={i === 0 ? 'is-on' : ''} />)}</div>}
      <p className="preview-card__text"><b>{account.username}</b> {text || <span className="preview-card__placeholder">說明文字</span>}</p>
    </article>
  );
}
