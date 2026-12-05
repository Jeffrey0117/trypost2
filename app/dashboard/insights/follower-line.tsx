'use client';

import { useState } from 'react';

// One account's followers per day: a single 2px line, recessive axis, hover shows the day's number.
const W = 320, H = 90, PAD = 6;
const LINE = '#257de0';

export function FollowerLine({ series }: { series: { day: string; followers: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (series.length === 0) return null;
  const values = series.map(s => s.followers);
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => series.length === 1 ? W / 2 : PAD + (i * (W - PAD * 2)) / (series.length - 1);
  const y = (v: number) => max === min ? H / 2 : H - PAD - ((v - min) / span) * (H - PAD * 2);
  const path = series.map((s, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(s.followers).toFixed(1)}`).join(' ');
  const step = series.length > 1 ? (W - PAD * 2) / (series.length - 1) : W;
  const label = (d: string) => d.slice(5).replace('-', '/');
  const h = hover === null ? null : series[hover];

  return (
    <div className="ins-line">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`粉絲數 ${label(series[0].day)} ${series[0].followers} 到 ${label(series[series.length - 1].day)} ${values[values.length - 1]}`}
        onMouseLeave={() => setHover(null)}>
        <line x1={0} x2={W} y1={H - 1} y2={H - 1} stroke="currentColor" strokeOpacity={0.12} />
        <path d={path} fill="none" stroke={LINE} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        {series.length === 1 && <circle cx={x(0)} cy={y(values[0])} r={4} fill={LINE} />}
        {h && hover !== null && <circle cx={x(hover)} cy={y(h.followers)} r={4} fill={LINE} stroke="#fff" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
        {series.map((s, i) => (
          <rect key={s.day} x={x(i) - step / 2} y={0} width={step} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      <div className="ins-line__axis"><span>{label(series[0].day)}</span>{h ? <b>{label(h.day)}：{h.followers.toLocaleString('zh-TW')} 粉絲</b> : null}<span>{label(series[series.length - 1].day)}</span></div>
    </div>
  );
}
