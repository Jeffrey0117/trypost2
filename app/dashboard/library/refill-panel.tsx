'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { RefillSetting } from '@/lib/library-refill';
import { MAX_SLOTS, parseSlots } from '@/lib/slot-times';
import { ChannelAvatar } from '../channel-avatar';
import { PLATFORM_NAME, type Account } from '../dashboard-context';
import { call } from './client';

/** How many posts a day the account's own times have room for. */
function roomPerDay(a: Account): number {
  const gap = a.queue_gap || 0;
  if (!gap) return parseSlots(a.post_slots || '').length;
  const start = a.quiet_start ?? 60, end = a.quiet_end ?? 480;
  const quiet = start === end ? 0 : (end - start + 1440) % 1440;
  return Math.max(1, Math.floor((1440 - quiet) / gap));
}

/** 自動補貨: one line per account. */
export function RefillPanel({ accounts, version, onChanged }: { accounts: Account[]; version: number; onChanged: (message: string) => void }) {
  const [settings, setSettings] = useState<RefillSetting[]>([]);
  const [busy, setBusy] = useState(0);
  const load = useCallback(async () => {
    const data = await call('GET', '/api/library/refill');
    if (!data.error) setSettings(data.accounts as RefillSetting[]);
  }, []);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load, version]);

  const save = async (account: Account, change: { enabled?: boolean; perDay?: number }) => {
    setBusy(account.id);
    const data = await call('PATCH', '/api/library/refill', { accountId: account.id, ...change });
    setBusy(0);
    const added = Number(data.added ?? 0);
    onChanged(data.error || (change.enabled === false ? `@${account.username} 停止補貨。已經在佇列的照發，要拿回來就篩「佇列中」收回庫裡`
      : added ? `@${account.username} 補了 ${added} 篇進佇列` : `@${account.username} 已儲存`));
    void load();
  };

  return (
    <div className="lib-refill">
      <p className="ar-hint">打開後，每 10 分鐘看一次，讓佇列一直有未來兩天的文。手動排的也算進每天的篇數。</p>
      <ul>
        {settings.map(s => {
          const account = accounts.find(a => a.id === s.account_id);
          if (!account) return null;
          const room = roomPerDay(account);
          return (
            <li key={s.account_id}>
              <span className="lib-refill__who"><ChannelAvatar username={account.username} platform={account.platform} src={account.avatar_url} size={24} />{account.username}</span>
              <label className="lib-refill__switch"><input type="checkbox" checked={s.enabled} disabled={busy === account.id} aria-label={`${PLATFORM_NAME[account.platform]} @${account.username} 自動補貨`}
                onChange={e => void save(account, { enabled: e.target.checked })} />{s.enabled ? '補貨中' : '關'}</label>
              <label>每天最多 <select value={s.per_day} disabled={busy === account.id} onChange={e => void save(account, { perDay: Number(e.target.value) })}>
                {Array.from({ length: MAX_SLOTS }, (_, n) => <option key={n + 1} value={n + 1}>{n + 1}</option>)}</select> 篇</label>
              <span className="lib-muted">庫存 {s.waiting}{s.queued ? ` · 佇列 ${s.queued}` : ''}</span>
              {room < s.per_day && <span className="lib-warn">這帳號的時段一天只排得下 {room} 篇，<Link href={`/dashboard/accounts/${account.id}`}>去改時段</Link></span>}
              {s.note && <span className="lib-warn">{s.note}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
