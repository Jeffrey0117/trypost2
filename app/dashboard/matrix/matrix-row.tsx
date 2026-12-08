'use client';

import { useEffect, useRef, useState } from 'react';
import { ChannelAvatar } from '../channel-avatar';
import type { Platform } from '../dashboard-context';

// One platform row of the 矩陣 sheet. Selects save at once; typing saves after a short pause (and on leaving the field).

export const STATES = ['待確認', '可申請', '未申請', '申請中', '卡住', '已開通／待測', '已開通', '略過'] as const;
export interface LinkedAccount { id: number; username: string; display_name: string; avatar_url: string; profile_url: string }
export interface Row {
  name: string; link: string; tip: string; custom: boolean; platform: Platform | null;
  status: string; handle: string; url: string; account: LinkedAccount | null;
}
export interface PickableAccount { id: number; platform: Platform; username: string; avatar_url: string }
export interface RowPatch { status?: string; handle?: string; url?: string; accountId?: number | null }

const TYPING_PAUSE_MS = 600;

export function safeUrl(value: string): string {
  try {
    const u = new URL(value.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
}

const tone = (s: string) => (s === '已開通' ? 'open' : s === '卡住' || s === '申請中' || s === '已開通／待測' ? 'wait' : '');

export function MatrixRow({ row, accounts, onSave }: { row: Row; accounts: PickableAccount[]; onSave: (patch: RowPatch) => void }) {
  const [handle, setHandle] = useState(row.handle);
  const [url, setUrl] = useState(row.url);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<RowPatch>({});

  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const patch = pending.current;
    pending.current = {};
    if (Object.keys(patch).length) onSave(patch);
  };
  const type = (patch: RowPatch) => {
    pending.current = { ...pending.current, ...patch };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, TYPING_PAUSE_MS);
  };
  // Leaving the page (or switching brand) mid-typing still saves.
  const flushRef = useRef(flush);
  useEffect(() => { flushRef.current = flush; });
  useEffect(() => () => flushRef.current(), []);

  const entry = safeUrl(row.link);
  const registered = safeUrl(url);
  const pickable = row.platform ? accounts.filter(a => a.platform === row.platform) : [];

  return (
    <tr>
      <th scope="row" title={row.tip || undefined}>
        <span className="matrix-name">{row.name}</span>
        {entry && <a className="matrix-mini" href={entry} target="_blank" rel="noopener noreferrer" aria-label={`開 ${row.name} 官方入口`}>開官方入口</a>}
      </th>
      <td>
        <select className="matrix-status" data-kind={tone(row.status)} aria-label={`${row.name} 狀態`} value={row.status} onChange={e => onSave({ status: e.target.value })}>
          {STATES.map(s => <option key={s}>{s}</option>)}
        </select>
      </td>
      <td>
        {row.account ? (
          <div className="matrix-linked">
            <ChannelAvatar username={row.account.username} platform={row.platform!} size={26} src={row.account.avatar_url} />
            <a href={row.account.profile_url} target="_blank" rel="noopener noreferrer">@{row.account.username}</a>
            <button type="button" className="post-link" onClick={() => onSave({ accountId: null })}>取消連結</button>
          </div>
        ) : (
          <>
            <div className="matrix-fields">
              <input value={handle} maxLength={150} placeholder="帳號／名稱" aria-label={`${row.name} 帳號名稱`}
                onChange={e => { setHandle(e.target.value); type({ handle: e.target.value }); }} onBlur={flush} />
              <input value={url} type="url" inputMode="url" maxLength={2048} placeholder="網址" aria-label={`${row.name} 帳號網址`}
                onChange={e => { setUrl(e.target.value); type({ url: e.target.value }); }} onBlur={flush} />
            </div>
            <div className="matrix-under">
              {registered && <a className="matrix-mini" href={registered} target="_blank" rel="noopener noreferrer">開已登記頁</a>}
              {url.trim() && !registered && <span className="matrix-mini matrix-warn">網址要以 https:// 開頭</span>}
              {pickable.length > 0 && (
                <select className="matrix-pick" aria-label={`${row.name} 連 PooPi 帳號`} value="" onChange={e => { if (e.target.value) onSave({ accountId: Number(e.target.value) }); }}>
                  <option value="">連 PooPi 帳號…</option>
                  {pickable.map(a => <option key={a.id} value={a.id}>@{a.username}</option>)}
                </select>
              )}
            </div>
          </>
        )}
      </td>
    </tr>
  );
}
