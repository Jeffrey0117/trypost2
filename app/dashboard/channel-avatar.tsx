'use client';

import { siInstagram, siThreads, siYoutube } from 'simple-icons';
import type { Platform } from './dashboard-context';

// The networks' official glyphs (Simple Icons, CC0), white on the brand colour.
const MARKS: Record<Platform, { title: string; path: string; bg: string; radius: number }> = {
  instagram: { title: 'Instagram', path: siInstagram.path, bg: `#${siInstagram.hex}`, radius: 6 },
  threads: { title: 'Threads', path: siThreads.path, bg: '#000000', radius: 12 },
  youtube: { title: 'YouTube', path: siYoutube.path, bg: `#${siYoutube.hex}`, radius: 6 },
  // not in Simple Icons: a plain D on Dcard's blue
  dcard: { title: 'Dcard', path: 'M4 2h8a10 10 0 0 1 0 20H4zM8.5 6.5v11H12a5.5 5.5 0 0 0 0-11z', bg: '#006aa6', radius: 6 },
};

export function PlatformMark({ platform, size = 14 }: { platform: Platform; size?: number }) {
  const mark = MARKS[platform];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label={mark.title} className="platform-mark">
      <rect width="24" height="24" rx={mark.radius} fill={mark.bg} />
      <path d={mark.path} fill="#fff" fillRule="evenodd" transform="translate(5 5) scale(0.5833)" />
    </svg>
  );
}

// The real profile picture when we have one; the initial shows through if it is missing or fails to load.
export function ChannelAvatar({ username, platform, size = 30, src }: { username: string; platform: Platform; size?: number; src?: string }) {
  return (
    <span className="channel-avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {(username[0] || '?').toUpperCase()}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="" className="channel-avatar__img" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.display = 'none'; }} />}
      <span className="channel-avatar__badge"><PlatformMark platform={platform} size={Math.round(size * 0.48)} /></span>
    </span>
  );
}
