'use client';

import type { Platform } from './dashboard-context';

// Initial in a circle with the network's mark in the corner, as TryPost shows channels.
export function PlatformMark({ platform, size = 14 }: { platform: Platform; size?: number }) {
  if (platform === 'instagram') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Instagram" className="platform-mark platform-mark--ig">
        <rect x="1" y="1" width="22" height="22" rx="6" />
        <rect x="6" y="6" width="12" height="12" rx="6" fill="none" stroke="#fff" strokeWidth="2.2" />
        <circle cx="17.6" cy="6.4" r="1.3" fill="#fff" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Threads" className="platform-mark platform-mark--threads">
      <circle cx="12" cy="12" r="11" />
      <text x="12" y="16.6" textAnchor="middle" fontSize="14" fontWeight="700" fill="#fff" fontFamily="Arial, sans-serif">@</text>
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
