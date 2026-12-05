'use client';

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Image as ImageIcon } from 'lucide-react';

// AutoReel's 排程月曆: one month grid, each day lists its posts by time, click an empty spot to schedule that day.
export interface CalendarPost { id: number; username: string | null; text: string; media: string[]; scheduled_at: number; posted_at: number | null; status: string }

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const PER_DAY = 4;
const DEFAULT_HOUR = 12;
const DEFAULT_LEAD_MIN = 5;

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const clock = (ms: number) => new Date(ms).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });

/** Noon on that day, but never earlier than a few minutes from now; null for a day already over. */
function pickTime(date: Date): number | null {
  const now = Date.now();
  const endOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59).getTime();
  if (endOfDay < now) return null;
  const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), DEFAULT_HOUR, 0).getTime();
  return Math.max(at, now + DEFAULT_LEAD_MIN * 60_000);
}

export function ScheduleCalendar({ posts, onPickDay }: { posts: CalendarPost[]; onPickDay: (at: number) => void }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [expanded, setExpanded] = useState<string | null>(null);

  const weeks = useMemo(() => {
    const byDay = new Map<string, CalendarPost[]>();
    for (const post of posts) {
      const key = dayKey(new Date(post.posted_at || post.scheduled_at));
      byDay.set(key, [...(byDay.get(key) || []), post]);
    }
    const y = month.getFullYear();
    const m = month.getMonth();
    const today = dayKey(new Date());
    const cells: ({ date: Date; key: string; isToday: boolean; items: CalendarPost[] } | null)[] = [];
    for (let i = 0; i < new Date(y, m, 1).getDay(); i++) cells.push(null);
    for (let day = 1; day <= new Date(y, m + 1, 0).getDate(); day++) {
      const date = new Date(y, m, day);
      const key = dayKey(date);
      const items = [...(byDay.get(key) || [])].sort((a, b) => (a.posted_at || a.scheduled_at) - (b.posted_at || b.scheduled_at));
      cells.push({ date, key, isToday: key === today, items });
    }
    while (cells.length % 7) cells.push(null);
    const rows = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
  }, [posts, month]);

  const pick = (date: Date) => {
    const at = pickTime(date);
    if (at !== null) onPickDay(at);
  };

  return (
    <section className="bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <button type="button" aria-label="上個月" className="px-2 py-1" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft className="h-4 w-4" /></button>
        <h3 className="text-sm font-semibold">{month.getFullYear()} 年 {month.getMonth() + 1} 月</h3>
        <button type="button" aria-label="下個月" className="px-2 py-1" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight className="h-4 w-4" /></button>
      </div>
      <div className="cal-grid">
        {WEEKDAYS.map(w => <div key={w} className="cal-head">{w}</div>)}
        {weeks.flat().map((cell, i) => cell ? (
          <div key={cell.key} className={`cal-cell ${cell.isToday ? 'cal-cell--today' : ''}`} onClick={() => pick(cell.date)} title="點一下排這天">
            <div className="cal-day">{cell.date.getDate()}</div>
            {(expanded === cell.key ? cell.items : cell.items.slice(0, PER_DAY)).map(item => (
              <div key={item.id} className={`cal-item cal-item--${item.status === 'scheduled' && item.scheduled_at <= Date.now() + 5_000 ? 'publishing' : item.status}`} title={`@${item.username || ''} ${item.text}`} onClick={e => e.stopPropagation()}>
                {clock(item.posted_at || item.scheduled_at)} {item.media.length > 0 && <ImageIcon className="cal-item__icon" />}{item.text || '（圖片）'}
              </div>
            ))}
            {cell.items.length > PER_DAY && (
              <button type="button" className="cal-more" onClick={e => { e.stopPropagation(); setExpanded(expanded === cell.key ? null : cell.key); }}>
                {expanded === cell.key ? '收起' : `+${cell.items.length - PER_DAY}`}
              </button>
            )}
          </div>
        ) : <div key={`empty-${i}`} className="cal-cell cal-cell--empty" />)}
      </div>
      <div className="cal-legend">
        <span><i className="cal-item--scheduled" />排程中</span>
        <span><i className="cal-item--posted" />已發出</span>
        <span><i className="cal-item--failed" />失敗</span>
      </div>
    </section>
  );
}
