'use client';

import { useState } from 'react';
import { PLATFORM_NAME, type Account, type Platform } from './dashboard-context';
import { ChannelAvatar } from './channel-avatar';
import { MediaThumb } from './media-thumb';

// Live preview per network, like TryPost's right-hand panel. One card per platform picked.
export function PostPreview({ accounts, text, images, thread = [], story = false, title = '', board = '' }: { accounts: Account[]; text: string; images: string[]; thread?: string[]; story?: boolean; title?: string; board?: string }) {
  const byPlatform = (['threads', 'instagram', 'youtube', 'dcard'] as Platform[])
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
      {shown.platform === 'dcard' ? <DcardCard account={shown} title={title} board={board} text={text} images={images} /> : shown.platform === 'youtube' ? <YouTubeCard account={shown} text={text} images={images} /> : shown.platform === 'instagram' && story ? <StoryCard account={shown} images={images} /> : shown.platform === 'instagram' ? <InstagramCard account={shown} text={text} images={images} /> : <><ThreadsCard account={shown} text={text} images={images} />
        {thread.filter(t => t.trim()).map((t, i) => <ThreadsCard key={i} account={shown} text={t} images={[]} reply />)}</>}
    </div>
  );
}

function ThreadsCard({ account, text, images, reply = false }: { account: Account; text: string; images: string[]; reply?: boolean }) {
  return (
    <article className={`preview-card preview-card--threads${reply ? ' preview-card--reply' : ''}`}>
      <ChannelAvatar username={account.username} platform="threads" size={36} src={account.avatar_url} />
      <div className="min-w-0 flex-1">
        <p className="preview-card__name">{account.username} <span>剛剛</span></p>
        {text ? <p className="preview-card__text">{text}</p> : <p className="preview-card__placeholder">內容會出現在這裡</p>}
        {images.length > 0 && (
          <div className="preview-threads-images">
            {images.map(name => <MediaThumb key={name} name={name} controls />)}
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
        {images[0] ? <MediaThumb name={images[0]} controls /> : <span>Instagram 要放圖或影片</span>}
        {images.length > 1 && <span className="preview-ig-count">1/{images.length}</span>}
      </div>
      {images.length > 1 && <div className="preview-ig-dots">{images.map((name, i) => <i key={name} className={i === 0 ? 'is-on' : ''} />)}</div>}
      <p className="preview-card__text"><b>{account.username}</b> {text || <span className="preview-card__placeholder">說明文字</span>}</p>
    </article>
  );
}

// Dcard: board, title, words, then the pictures (the script adds them after the words).
function DcardCard({ account, title, board, text, images }: { account: Account; title: string; board: string; text: string; images: string[] }) {
  return (
    <article className="preview-card preview-card--threads">
      <ChannelAvatar username={account.username} platform="dcard" size={36} src={account.avatar_url} />
      <div className="min-w-0 flex-1">
        <p className="preview-card__name">{board || '看板'} <span>@{account.username}</span></p>
        <p className="preview-card__text"><b>{title || '標題'}</b></p>
        {text ? <p className="preview-card__text">{text}</p> : <p className="preview-card__placeholder">內容會出現在這裡</p>}
        {images.length > 0 && <div className="preview-threads-images">{images.map(name => <MediaThumb key={name} name={name} controls />)}</div>}
      </div>
    </article>
  );
}

// YouTube: the video, then the first line as its title (that is what YouTube shows), then the channel.
function YouTubeCard({ account, text, images }: { account: Account; text: string; images: string[] }) {
  const video = images.find(name => name.endsWith('.mp4'));
  const title = text.split('\n').map(l => l.trim()).find(Boolean);
  return (
    <article className="preview-card preview-card--ig">
      <div className="preview-ig-image">
        {video ? <MediaThumb name={video} controls /> : <span>YouTube 只能發影片</span>}
      </div>
      <p className="preview-card__text"><b>{title || <span className="preview-card__placeholder">第一行會是影片標題</span>}</b></p>
      <header><ChannelAvatar username={account.username} platform="youtube" size={30} src={account.avatar_url} /><b>{account.username}</b></header>
    </article>
  );
}

// IG 限時動態 as it will look: 9:16, the picture whole in the middle on a blurred copy of itself, no text.
function StoryCard({ account, images }: { account: Account; images: string[] }) {
  const media = images[0];
  const still = media && !media.endsWith('.mp4');
  return (
    <article className="preview-story">
      {still && <div className="preview-story__bg" style={{ backgroundImage: `url(/api/media/${media})` }} />}
      <div className="preview-story__media">{media ? <MediaThumb name={media} controls /> : <span>限時動態要一張圖或一支影片</span>}</div>
      <header><ChannelAvatar username={account.username} platform="instagram" size={26} src={account.avatar_url} /><b>{account.username}</b></header>
    </article>
  );
}
