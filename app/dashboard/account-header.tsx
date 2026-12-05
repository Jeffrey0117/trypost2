'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Pencil, Zap } from 'lucide-react';
import { PLATFORM_NAME, useDashboard, type Account, type Post } from './dashboard-context';
import { ChannelAvatar } from './channel-avatar';

// The top of one account's own page: who it is, what it has done, and the two things you do with it.
interface ReplyStats { rules: number; replied: number }

const postedInLastDays = (list: Post[], days: number) => {
  const since = Date.now() - days * 86400_000;
  return list.filter(p => p.status === 'posted' && (p.posted_at ?? 0) >= since).length;
};
const profileUrl = (a: Account) => a.platform === 'instagram' ? `https://www.instagram.com/${a.username}/` : `https://www.threads.com/@${a.username}`;

export function AccountHeader({ account }: { account: Account }) {
  const { posts, openComposer, setChannel } = useDashboard();
  const [replies, setReplies] = useState<ReplyStats | null>(null);

  useEffect(() => {
    let alive = true;
    void fetch('/api/auto-reply').then(r => r.ok ? r.json() : null).then(data => {
      if (!alive || !data) return;
      const row = (data.stats as ({ account_id: number } & ReplyStats)[] | undefined)?.find(s => s.account_id === account.id);
      setReplies({ rules: row?.rules ?? 0, replied: row?.replied ?? 0 });
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [account.id]);

  const mine = posts.filter(p => p.account_id === account.id);
  const posted = mine.filter(p => p.status === 'posted').length;
  const scheduled = mine.filter(p => p.status === 'scheduled' || p.status === 'publishing').length;
  const failed = mine.filter(p => p.status === 'failed' || p.status === 'unknown').length;
  const thisWeek = postedInLastDays(mine, 7);

  return (
    <section className="acct-hero">
      <div className="acct-hero__who">
        <ChannelAvatar username={account.username} platform={account.platform} size={64} src={account.avatar_url} />
        <div className="min-w-0">
          <h1>{account.display_name || account.username}</h1>
          <p>
            <a href={profileUrl(account)} target="_blank" rel="noopener noreferrer">@{account.username}<ExternalLink className="h-3 w-3" /></a>
            <span>{PLATFORM_NAME[account.platform]}</span>
            <button type="button" className="post-link" onClick={() => setChannel(null)}>回全部帳號</button>
          </p>
        </div>
        <div className="acct-hero__actions">
          <button type="button" className="flex items-center gap-1.5 bg-black px-4 py-2 text-sm" onClick={() => openComposer(null, [account.id])}><Pencil className="h-4 w-4" />幫它發文</button>
          <Link href="/dashboard/auto-reply" className="acct-hero__ghost"><Zap className="h-4 w-4" />自動回覆</Link>
        </div>
      </div>
      <div className="acct-stats">
        <Stat label="已發出" value={posted} sub={thisWeek ? `這 7 天 ${thisWeek} 篇` : undefined} />
        <Stat label="排程中" value={scheduled} />
        <Stat label="失敗" value={failed} warn={failed > 0} />
        <Stat label="自動回覆" value={replies?.replied ?? '–'} sub={replies ? (replies.rules ? `${replies.rules} 條規則開著` : '還沒設') : undefined} suffix="則" />
      </div>
    </section>
  );
}

function Stat({ label, value, sub, warn, suffix }: { label: string; value: number | string; sub?: string; warn?: boolean; suffix?: string }) {
  const zero = value === 0;
  return (
    <div className={`acct-stat ${warn ? 'is-warn' : ''} ${zero ? 'is-zero' : ''}`}>
      <span>{label}</span>
      <b>{value}{suffix && value !== '–' && <small>{suffix}</small>}</b>
      {sub && <em>{sub}</em>}
    </div>
  );
}
