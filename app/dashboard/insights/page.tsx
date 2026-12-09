'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { FileBarChart2, TrendingUp } from 'lucide-react';
import { PLATFORM_NAME } from '../dashboard-context';
import { ChannelAvatar, PlatformMark } from '../channel-avatar';
import { FollowerLine } from './follower-line';
import { TopPosts } from './top-posts';
import type { InsightsReport, RangeKey } from '@/lib/insights-report';

// 成效: 成效報表 (what our posts did this period vs the one before) and 粉絲成長 (followers per account per day).
const RANGES: { key: RangeKey; label: string }[] = [
  { key: '7d', label: '近7天' }, { key: '30d', label: '近30天' }, { key: 'month', label: '本月' }, { key: 'lastmonth', label: '上個月' }, { key: '90d', label: '近90天' },
];
const md = (ms: number) => new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Taipei' }).format(new Date(ms));
const fmt = (n: number) => n.toLocaleString('zh-TW');

export default function InsightsRoute() {
  return <Suspense fallback={<div className="p-6 text-gray-500">載入中…</div>}><InsightsPage /></Suspense>;
}

function InsightsPage() {
  const params = useSearchParams();
  const tab = params.get('tab') === 'growth' ? 'growth' : 'report';
  const [range, setRange] = useState<RangeKey>(tab === 'growth' ? '90d' : 'month');
  const [data, setData] = useState<InsightsReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/insights?range=${range}`).then(r => r.ok ? r.json() : Promise.reject()).then(d => { if (alive) { setData(d); setFailed(false); } }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [range]);

  return (
    <div className="p-6">
      <nav className="ins-tabs" aria-label="成效">
        <Link href="/dashboard/insights" className={tab === 'report' ? 'is-on' : ''}><FileBarChart2 className="h-4 w-4" />成效報表</Link>
        <Link href="/dashboard/insights?tab=growth" className={tab === 'growth' ? 'is-on' : ''}><TrendingUp className="h-4 w-4" />粉絲成長</Link>
      </nav>
      <div className="ins-ranges" role="group" aria-label="期間">
        {RANGES.map(r => <button key={r.key} type="button" className={range === r.key ? 'is-on' : ''} onClick={() => setRange(r.key)}>{r.label}</button>)}
      </div>
      {failed && <p className="text-sm text-red-700">讀不到資料，重新整理看看</p>}
      {!data && !failed && <p className="text-sm text-gray-500">載入中…</p>}
      {data && (tab === 'report' ? <Report data={data} /> : <Growth data={data} />)}
    </div>
  );
}

function compare(now: number, before: number, unit: string): string {
  if (before === 0 && now === 0) return '跟前一段一樣都是 0';
  if (before === 0) return `前一段是 0${unit}，這段才開始有`;
  const diff = now - before;
  const pct = Math.round((diff / before) * 100);
  return diff === 0 ? '跟前一段一樣' : `比前一段${diff > 0 ? '多' : '少'} ${fmt(Math.abs(diff))}${unit}（${diff > 0 ? '+' : ''}${pct}%）`;
}

function Report({ data }: { data: InsightsReport }) {
  const { totals: t, previous: p, range } = data;
  const missing = data.followers.filter(f => f.statsError);
  return (
    <section className="ins-sheet">
      <header>
        <div><small>成效報表</small><h1>{md(range.from)} – {md(range.to - 1)}</h1></div>
        <p>只算用這裡發出去的貼文{range.ongoing && <><br />這段還沒結束，數字算到現在</>}</p>
      </header>
      <div className="ins-nums">
        <Num label="發文" value={t.posts} unit="篇" note={compare(t.posts, p.posts, '篇')} />
        <Num label="貼文總互動（讚、留言、分享、收藏）" value={t.interactions} unit="次" note={compare(t.interactions, p.interactions, '次')} />
        <Num label="自動回覆" value={t.autoReplies} unit="則" note={compare(t.autoReplies, p.autoReplies, '則')} />
      </div>
      <p className="ins-muted">前一段是 {md(range.prevFrom)} – {md(range.prevTo - 1)}。數字每幾小時更新一次。</p>
      {missing.length > 0 && (
        <p className="ins-warn">{missing.map(m => `${m.platform === 'instagram' ? 'IG' : 'Threads'} @${m.username}`).join('、')} 還沒給「看成效」的權限，這些帳號的數字是 0。到<Link href="/dashboard/credentials">帳號管理</Link>按「重新授權」。</p>
      )}
      <h2>各平台成效</h2>
      <table className="ins-table">
        <thead><tr><th>平台</th><th>篇數</th><th>播放</th><th>按讚</th><th>留言</th><th>分享</th><th>收藏</th></tr></thead>
        <tbody>
          {data.platforms.length === 0 && <tr><td colSpan={7} className="ins-muted">這段時間沒有發文</td></tr>}
          {data.platforms.map(r => (
            <tr key={r.platform}>
              <td><span className="ins-plat"><PlatformMark platform={r.platform} size={18} />{PLATFORM_NAME[r.platform]}</span></td>
              <td>{fmt(r.posts)}</td><td>{fmt(r.views)}</td><td>{fmt(r.likes)}</td><td>{fmt(r.comments)}</td><td>{fmt(r.shares)}</td>
              <td>{r.platform === 'threads' ? <span className="ins-muted" title="Threads 沒有收藏數">–</span> : fmt(r.saves)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>表現最好的貼文</h2>
      <TopPosts posts={data.topPosts} />
    </section>
  );
}

function Num({ label, value, unit, note }: { label: string; value: number; unit: string; note: string }) {
  return <div className="ins-num"><span>{label}</span><b className={value ? '' : 'is-zero'}>{fmt(value)}<small>{unit}</small></b><em>{note}</em></div>;
}

function Growth({ data }: { data: InsightsReport }) {
  return (
    <section>
      <p className="ins-muted mb-3">每天記一次粉絲數。平台不給以前的數字，所以從開始記的那天起才有線。</p>
      <div className="ins-grid">
        {data.followers.map(f => (
          <article key={f.accountId} className="ins-card">
            <header>
              <ChannelAvatar username={f.username} platform={f.platform} size={30} src={f.avatar} />
              <b>{PLATFORM_NAME[f.platform]} @{f.username}</b>
            </header>
            {f.statsError && f.current === null ? (
              <p className="ins-warn">要<Link href="/dashboard/credentials">重新授權</Link>才讀得到粉絲數</p>
            ) : f.current === null ? (
              <p className="ins-muted">還沒記到，一小時內會有第一筆</p>
            ) : (
              <>
                <div className="ins-card__num">
                  <b>{fmt(f.current)}<small>粉絲</small></b>
                  <span>這段 <em className={f.change ? (f.change > 0 ? 'is-up' : 'is-down') : ''}>{f.change && f.change > 0 ? '+' : ''}{fmt(f.change ?? 0)}</em>{f.since && <small>從 {f.since.slice(5).replace('-', '/')} 開始記</small>}</span>
                </div>
                <FollowerLine series={f.series} />
              </>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
