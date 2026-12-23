'use client';

import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { Material } from '@/lib/materials';
import { PLATFORM_NAME, type Account } from '../dashboard-context';
import { call, type Term } from '../library/client';

const MAX = 5;

/** AI 寫文 for one material: how many, which account, optional series / strategies / direction. */
export function WritePanel({ material, terms, accounts, onStarted, onCancel }: {
  material: Material; terms: Term[]; accounts: Account[]; onStarted: (message: string) => void; onCancel: () => void;
}) {
  const [count, setCount] = useState(3);
  const [accountId, setAccountId] = useState<number | null>(accounts.length === 1 ? accounts[0].id : null);
  const [topic, setTopic] = useState(material.topic);
  const [series, setSeries] = useState('');
  const [strategies, setStrategies] = useState<string[]>([]);
  const [direction, setDirection] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const names = (kind: Term['kind']) => terms.filter(t => t.kind === kind);
  const next = terms.find(t => t.kind === 'series' && t.name === series)?.next_number;

  const start = async () => {
    setBusy(true); setError('');
    const r = await call('POST', '/api/library/materials/write', { id: material.id, count, accountId, topic, series, strategies, direction });
    setBusy(false);
    if (r.error) { setError(r.error); return; }
    onStarted(`開始寫「${material.title}」，大約一兩分鐘，寫好會放在內容庫「暫停」`);
  };

  return (
    <div className="mat-form">
      <label>幾篇<select value={count} onChange={e => setCount(Number(e.target.value))}>
        {Array.from({ length: MAX }, (_, n) => <option key={n + 1} value={n + 1}>{n + 1} 篇，角度都不同</option>)}</select></label>
      <label>帳號<select value={accountId ?? ''} onChange={e => setAccountId(Number(e.target.value) || null)}>
        <option value="">選一個帳號</option>{accounts.map(a => <option key={a.id} value={a.id}>{PLATFORM_NAME[a.platform]} @{a.username}</option>)}</select></label>
      <label>主題<select value={topic} onChange={e => setTopic(e.target.value)}><option value="">（沒有）</option>
        {names('topic').map(t => <option key={t.id}>{t.name}</option>)}</select></label>
      <label>系列<select value={series} onChange={e => setSeries(e.target.value)}><option value="">不放進系列</option>
        {names('series').map(t => <option key={t.id}>{t.name}</option>)}</select>
        {series && <span className="lib-muted">從 #{String(next ?? 1).padStart(3, '0')} 接著編</span>}</label>
      <fieldset className="is-full"><legend>敘事策略（不選就讓 AI 自己混，幾篇之間會錯開）</legend>
        {names('strategy').map(t => {
          const on = strategies.includes(t.name);
          return <button key={t.id} type="button" title={t.note} aria-pressed={on} className={`lib-chip ${on ? 'is-on' : ''}`} onClick={() => setStrategies(on ? strategies.filter(s => s !== t.name) : [...strategies, t.name])}>{t.name}</button>;
        })}
      </fieldset>
      <label className="is-full">這次的方向（可空白）<input type="text" value={direction} placeholder="例如：一篇跟 Swiper 比較、一篇講怎麼叫 AI 用它" onChange={e => setDirection(e.target.value)} /></label>
      <p className="is-full lib-muted">用這台電腦的 Claude 訂閱寫，不另外花錢。寫完會再請 AI 跑 12 項品質檢查，結果附在每篇文章上。</p>
      {error && <p role="alert" className="is-full text-sm text-red-700">{error}</p>}
      <div className="lib-edit__actions is-full">
        <button type="button" onClick={onCancel}>取消</button>
        <button type="button" className="bg-black" disabled={busy || !accountId} onClick={() => void start()}><Sparkles className="h-4 w-4" />{busy ? '等一下…' : `寫 ${count} 篇`}</button>
      </div>
    </div>
  );
}
