'use client';

import { useEffect, useState } from 'react';

// Same picker as AutoReel's schedule modal: a datetime field, quick "+N" bumps, a live clock and how far away it is.
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const nowMs = () => Date.now();

function bumped(value: string, minutes: number): string {
  const current = value ? new Date(value).getTime() : NaN;
  const base = Number.isNaN(current) || current < nowMs() ? nowMs() : current;
  return toLocalInput(base + minutes * 60_000);
}

const BUMPS: { label: string; minutes: number }[] = [
  { label: '+15分', minutes: 15 },
  { label: '+30分', minutes: 30 },
  { label: '+1時', minutes: 60 },
  { label: '+3時', minutes: 180 },
  { label: '+6時', minutes: 360 },
  { label: '+1天', minutes: 1440 },
];

function describeDelta(minutes: number): string {
  if (minutes < 0) return `已過期 ${Math.abs(minutes)} 分鐘`;
  if (minutes < 60) return `${minutes} 分鐘後發`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return `${hours} 小時${rest ? ` ${rest} 分` : ''}後發`;
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return `${days} 天${restHours ? ` ${restHours} 小時` : ''}後發`;
}

/** resetValue: where 重設 goes back to (editing a queued post → its original time); default = now + defaultLeadMin.
 *  after: the post right before this one (ms) → a 接上一篇 button jumps there, then +N counts from it. */
export function WhenPicker({ value, onChange, defaultLeadMin, resetValue, after }: { value: string; onChange: (value: string) => void; defaultLeadMin: number; resetValue?: string; after?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const bump = (minutes: number) => onChange(bumped(value, minutes));

  const target = value ? new Date(value).getTime() : NaN;
  const delta = Number.isNaN(target) ? null : Math.round((target - now) / 60_000);

  return (
    <div className="when-picker">
      <input type="datetime-local" value={value} onChange={e => onChange(e.target.value)} aria-label="發文時間" className="w-full text-sm" />
      <div className="when-picker__bumps">
        <button type="button" title="跳到現在，再按 +N 就是從現在算" onClick={() => onChange(toLocalInput(nowMs()))}>現在</button>
        {after !== undefined && <button type="button" title="跳到上一篇的發文時間，再按 +N 就是上一篇之後" onClick={() => onChange(toLocalInput(after))}>接上一篇</button>}
        {BUMPS.map(b => <button key={b.label} type="button" onClick={() => bump(b.minutes)}>{b.label}</button>)}
        <button type="button" className="when-picker__reset" onClick={() => onChange(resetValue ?? toLocalInput(nowMs() + defaultLeadMin * 60_000))}>重設</button>
      </div>
      <div className="when-picker__hint">
        <span>現在：{new Date(now).toLocaleString('zh-TW', { hour12: false })}</span>
        {delta !== null && <span className={delta < 0 ? 'text-red-700' : ''}>（{describeDelta(delta)}）</span>}
      </div>
    </div>
  );
}
