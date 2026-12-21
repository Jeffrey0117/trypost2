'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, History, Pencil, Send, Users, Zap } from 'lucide-react';
import { PLATFORM_NAME, useDashboard } from './dashboard-context';
import { ChannelAvatar } from './channel-avatar';
import { QuickPost } from './quick-post';

// The home page (like Pochi's): shortcuts, an "all good?" strip, connected accounts, then numbers.
// Charts follow the dataviz rules: one series per chart, every bar labelled, status colours only with words.
interface Overview {
  accounts: { total: number; expired: number };
  posts: { posted: number; scheduled: number; failed: number; daily: { day: string; count: number }[]; byPlatform: { threads: number; instagram: number } };
  replies: { rules: number; replied24h: number; replied30d: number; failed30d: number; comments30d: number; daily: { day: string; count: number }[]; topRules: { id: number; username: string; platform: string; keywords: string[]; count: number }[] };
  heatmap: number[][];
}

const isExpired = (ms: number | null) => ms !== null && ms <= Date.now();
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
// Sequential blue (reference palette steps 100 → 600) for the heatmap; empty cells stay neutral.
const HEAT = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac'];

export function OverviewPage() {
  const { accounts, openComposer, setChannel } = useDashboard();
  const [data, setData] = useState<Overview | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => fetch('/api/stats').then(r => (r.ok ? r.json() : null)).then(j => { if (alive && j) setData(j); }).catch(() => undefined);
    void load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  // Each problem links to where it gets fixed.
  const problems = data ? [
    data.posts.failed ? { text: `${data.posts.failed} 篇發文失敗`, href: '/dashboard/history?show=failed' } : null,
    data.accounts.expired ? { text: `${data.accounts.expired} 個帳號授權過期`, href: '/dashboard/credentials' } : null,
  ].filter((p): p is { text: string; href: string } => p !== null) : [];

  return (
    <div className="p-6 ov">
      <QuickPost />
      <h1>總覽</h1>
      <div className="ov-shortcuts">
        <button type="button" onClick={() => openComposer()}><span className="ov-ic ov-ic--main"><Send className="h-5 w-5" /></span>發布貼文</button>
        <Link href="/dashboard/auto-reply"><span className="ov-ic"><Zap className="h-5 w-5" /></span>自動回覆</Link>
        <Link href="/dashboard/credentials"><span className="ov-ic"><Users className="h-5 w-5" /></span>帳號管理</Link>
        <Link href="/dashboard/history"><span className="ov-ic"><History className="h-5 w-5" /></span>貼文紀錄</Link>
      </div>

      <section className="ov-card">
        <p className={`ov-health ${problems.length ? 'is-bad' : ''}`}>
          {problems.length ? <><AlertTriangle className="h-4 w-4" />要處理：{problems.map((p, i) => <span key={p.href}>{i > 0 && '、'}<Link href={p.href} className="ov-health__link">{p.text} →</Link></span>)}</> : <><CheckCircle2 className="h-4 w-4" />一切正常</>}
        </p>
        <div className="ov-nums">
          <Num value={data?.replies.replied24h} label="自動回覆" sub="近 24 小時" />
          <Num value={data?.posts.posted} label="已發布貼文" sub={data ? `${data.posts.scheduled} 篇排程中` : ''} />
          <Num value={data?.replies.rules} label="自動回覆規則" sub="運作中" />
          <Num value={data?.accounts.total} label="已連接帳號" sub={data ? (data.accounts.expired ? `${data.accounts.expired} 個要重新授權` : '都正常') : ''} />
        </div>
      </section>

      <section className="ov-card">
        <h2>已連接的帳號 <span>{accounts?.length ?? 0}</span></h2>
        <div className="ov-accounts">
          {accounts?.map(a => (
            <div key={a.id} className="ov-acct">
              <button type="button" className="ov-acct__who" onClick={() => setChannel(a.id)} title={`看 @${a.username}`}>
                <ChannelAvatar username={a.username} platform={a.platform} size={40} src={a.avatar_url} />
                <span><b>@{a.username}</b><small><i className={isExpired(a.expires_at) ? 'is-bad' : ''} />{PLATFORM_NAME[a.platform]}</small></span>
              </button>
              <button type="button" className="ov-acct__post" onClick={() => openComposer(null, [a.id])}><Pencil className="h-3.5 w-3.5" />發布貼文</button>
            </div>
          ))}
        </div>
      </section>

      {data && <Charts data={data} />}
    </div>
  );
}

function Num({ value, label, sub }: { value: number | undefined; label: string; sub: string }) {
  return <div className="ov-num"><b className={value ? '' : 'is-zero'}>{value ?? '–'}</b><span>{label}</span><small>{sub}</small></div>;
}

function Charts({ data }: { data: Overview }) {
  const r = data.replies;
  const unreplied = Math.max(r.comments30d - r.replied30d - r.failed30d, 0);
  const totalComments = r.replied30d + r.failed30d + unreplied;
  const platTotal = data.posts.byPlatform.threads + data.posts.byPlatform.instagram;
  return (
    <>
      <section className="ov-card ov-replies">
        <div className="ov-hero"><small>近 30 天自動回覆替你回了</small><b>{r.replied30d}</b><span>則留言</span>
          {totalComments > 0 && <em>共 {totalComments} 則留言，{unreplied} 則沒回</em>}</div>
        {totalComments > 0 ? (
          <div className="ov-status">
            <div className="ov-status__bar" role="img" aria-label={`已回覆 ${r.replied30d}、沒回 ${unreplied}、回覆失敗 ${r.failed30d}`}>
              {r.replied30d > 0 && <i className="is-good" style={{ flexGrow: r.replied30d }} />}
              {unreplied > 0 && <i className="is-none" style={{ flexGrow: unreplied }} />}
              {r.failed30d > 0 && <i className="is-bad" style={{ flexGrow: r.failed30d }} />}
            </div>
            <ul>
              <li><i className="is-good" />已回覆<b>{r.replied30d}</b></li>
              <li><i className="is-none" />沒回（沒中關鍵字或同一人）<b>{unreplied}</b></li>
              <li><i className="is-bad" />回覆失敗<b>{r.failed30d}</b></li>
            </ul>
          </div>
        ) : <p className="ov-empty">{r.rules ? '還沒收到新留言。' : <>還沒開自動回覆。<Link href="/dashboard/auto-reply">去設定</Link></>}</p>}
      </section>

      <div className="ov-grid">
        <section className="ov-card">
          <h2>發文頻率 <span>近 30 天 {data.posts.daily.reduce((s, d) => s + d.count, 0)} 篇</span></h2>
          <Bars rows={data.posts.daily} unit="篇" />
        </section>
        <section className="ov-card">
          <h2>各平台發文量 <span>近 30 天</span></h2>
          {platTotal ? (['threads', 'instagram'] as const).map((p, i) => {
            const n = data.posts.byPlatform[p];
            return (
              <div key={p} className="ov-split">
                <p><span>{PLATFORM_NAME[p]}</span><b>{n} / {platTotal}（{Math.round((n / platTotal) * 100)}%）</b></p>
                <div className="ov-split__track"><i style={{ width: `${(n / platTotal) * 100}%`, background: i === 0 ? '#257de0' : '#f47230' }} /></div>
              </div>
            );
          }) : <p className="ov-empty">這 30 天還沒發文</p>}
        </section>
        <section className="ov-card">
          <h2>回覆最多次的規則</h2>
          {r.topRules.length ? (
            <ol className="ov-rank">
              {r.topRules.map(t => (
                <li key={t.id}><span>@{t.username} · {t.keywords.length ? t.keywords.join('、') : '每則都回'}</span><b>{t.count} 次</b>
                  <div className="ov-split__track"><i style={{ width: `${(t.count / r.topRules[0].count) * 100}%` }} /></div></li>
              ))}
            </ol>
          ) : <p className="ov-empty">還沒有回覆紀錄</p>}
        </section>
        <section className="ov-card">
          <h2>留言時段熱力圖 <span>近 30 天，台北時間</span></h2>
          <Heatmap grid={data.heatmap} />
        </section>
      </div>
    </>
  );
}

/** Single series, one bar per day; every bar has a hover label (day + count). */
function Bars({ rows, unit }: { rows: { day: string; count: number }[]; unit: string }) {
  const max = Math.max(1, ...rows.map(r => r.count));
  if (!rows.some(r => r.count)) return <p className="ov-empty">這 30 天還沒發文</p>;
  return (
    <div className="ov-bars">
      <div className="ov-bars__plot">
        {rows.map(r => (
          <div key={r.day} className="ov-bars__col" title={`${r.day}：${r.count} ${unit}`}>
            {r.count > 0 && <span>{r.count}</span>}
            <i style={{ height: `${(r.count / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="ov-bars__axis"><span>{rows[0].day}</span><span>{rows[Math.floor(rows.length / 2)].day}</span><span>{rows[rows.length - 1].day}</span></div>
    </div>
  );
}

function Heatmap({ grid }: { grid: number[][] }) {
  const max = Math.max(0, ...grid.flat());
  if (!max) return <p className="ov-empty">開了自動回覆之後，這裡會顯示大家都在幾點留言</p>;
  const step = (n: number) => (n ? HEAT[Math.min(HEAT.length - 1, Math.floor((n / max) * (HEAT.length - 1)))] : undefined);
  return (
    <div className="ov-heat">
      <div className="ov-heat__hours"><span />{[0, 3, 6, 9, 12, 15, 18, 21].map(h => <span key={h} style={{ gridColumn: `${h + 2} / span 3` }}>{String(h).padStart(2, '0')}</span>)}</div>
      {grid.map((row, d) => (
        <div key={d} className="ov-heat__row">
          <span>週{WEEK[d]}</span>
          {row.map((n, h) => <i key={h} style={{ background: step(n) }} title={`週${WEEK[d]} ${String(h).padStart(2, '0')}:00：${n} 則留言`} />)}
        </div>
      ))}
    </div>
  );
}
