'use client';

import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Post } from './dashboard-context';

// A small month for one account's page: a dot under each day that has posts (green = all out, grey = waiting,
// red = something failed). Click a day to show only that day's posts; click it again (or 全部) to clear.
const dayKey = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const thisMonth = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); };
const todayKey = () => dayKey(Date.now());

export function MiniCalendar({ posts, picked, onPick }: { posts: Post[]; picked: string | null; onPick: (key: string | null) => void }) {
  const [month, setMonth] = useState(thisMonth);
  const byDay = new Map<string, Post[]>();
  for (const p of posts) { const k = dayKey(p.posted_at || p.scheduled_at); byDay.set(k, [...(byDay.get(k) ?? []), p]); }
  const first = month.getDay();
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const today = todayKey();
  const tone = (list: Post[]) => list.some(p => p.status === 'failed' || p.status === 'unknown') ? 'is-bad' : list.every(p => p.status === 'posted') ? 'is-ok' : 'is-wait';

  return (
    <div className="mini-cal">
      <div className="mini-cal__head">
        <button type="button" aria-label="上個月" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() - 1, 1))}><ChevronLeft className="h-4 w-4" /></button>
        <b>{month.getFullYear()} 年 {month.getMonth() + 1} 月</b>
        <button type="button" aria-label="下個月" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() + 1, 1))}><ChevronRight className="h-4 w-4" /></button>
      </div>
      <div className="mini-cal__grid">
        {['日', '一', '二', '三', '四', '五', '六'].map(w => <span key={w} className="mini-cal__wd">{w}</span>)}
        {Array.from({ length: first }, (_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const d = i + 1;
          const key = `${month.getFullYear()}-${month.getMonth()}-${d}`;
          const list = byDay.get(key);
          return (
            <button key={key} type="button" className={`mini-cal__day${key === today ? ' is-today' : ''}${key === picked ? ' is-picked' : ''}`}
              onClick={() => onPick(key === picked ? null : key)} title={list ? `${list.length} 篇` : ''}>
              {d}{list && <i className={tone(list)} />}
            </button>
          );
        })}
      </div>
      <div className="mini-cal__legend"><span><i className="is-ok" />已發出</span><span><i className="is-wait" />排程中</span><span><i className="is-bad" />失敗</span></div>
    </div>
  );
}

/** Same day key the calendar uses, for filtering the list. */
export const postDayKey = (p: Post) => dayKey(p.posted_at || p.scheduled_at);
