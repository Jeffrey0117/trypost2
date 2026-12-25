'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

// Shell state shared by every dashboard page: accounts, posts, the composer and the sending popup.
// Which account is open is the URL (/dashboard/accounts/<id>), not hidden state — every page has its own address.
export type Platform = 'threads' | 'instagram' | 'youtube' | 'dcard';
/** The two networks with auto-reply, 內容庫 and 也發到. */
export const isMeta = (platform: Platform) => platform === 'threads' || platform === 'instagram';
export interface Account { id: number; username: string; platform: Platform; expires_at: number | null; display_name?: string; avatar_url?: string; post_slots?: string; queue_gap?: number; quiet_start?: number; quiet_end?: number; stats_error?: string }
export type PostStatus = 'scheduled' | 'publishing' | 'posted' | 'failed' | 'unknown';
export interface Post {
  id: number;
  account_id: number;
  username: string | null;
  platform: Platform | null;
  text: string;
  media: string[];
  kind?: 'post' | 'story';
  /** 1 = 排隊中: time follows the account's 發文時段 */
  queued?: number;
  scheduled_at: number;
  status: PostStatus;
  threads_url: string | null;
  error: string | null;
  /** 串文: own follow-up comments (Threads) */
  replies?: string[];
  /** Which follow-up did not go out (the post is up) */
  reply_error?: string | null;
  /** Dcard only */
  title?: string;
  board?: string;
  posted_at: number | null;
  created_at?: number;
}
export interface SendJob { ids: number[]; kind: 'text' | 'image' | 'video'; startedAt: number }
/** edit: 修改 an existing scheduled post in the same window (its account, words, media, 串文 and time). */
/** quick: opened from the phone account picker, so the window shows only that account (no channel strip). */
export interface ComposerRequest { at: number | null; accountIds: number[]; nonce: number; edit?: Post; copyFrom?: Post; quick?: boolean }

interface DashboardState {
  accounts: Account[] | null;
  posts: Post[];
  reload: () => Promise<void>;
  channel: number | null;
  setChannel: (id: number | null) => void;
  composer: ComposerRequest | null;
  openComposer: (at?: number | null, accountIds?: number[], opts?: { quick?: boolean }) => void;
  editInComposer: (post: Post) => void;
  /** 再排一篇: a new post starting from this one's words, media and 串文 (same account). */
  copyInComposer: (post: Post) => void;
  closeComposer: () => void;
  sendJob: SendJob | null;
  setSendJob: (job: SendJob | null) => void;
  notice: string;
  setNotice: (message: string) => void;
}

const Ctx = createContext<DashboardState | null>(null);

export function DashboardProvider({ children }: { children: React.ReactNode }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const pathname = usePathname();
  const router = useRouter();
  const match = /^\/dashboard\/accounts\/(\d+)/.exec(pathname || '');
  const channel = match ? Number(match[1]) : null;
  const setChannel = useCallback((id: number | null) => { router.push(id ? `/dashboard/accounts/${id}` : '/dashboard'); }, [router]);
  const [composer, setComposer] = useState<ComposerRequest | null>(null);
  const [notice, setNotice] = useState('');
  const [sendJob, setSendJob] = useState<SendJob | null>(null);

  const reload = useCallback(async () => {
    const res = await fetch('/api/compose').catch(() => null);
    if (!res?.ok) return;
    const data = await res.json();
    setAccounts([...(data.accounts || [])]);
    setPosts([...(data.posts || [])]);
  }, []);

  // Watch closely while something is going out, otherwise check now and then.
  const sending = posts.some(isSending);
  useEffect(() => {
    const first = setTimeout(() => { void reload(); }, 0);
    const timer = setInterval(() => { void reload(); }, sending ? 3_000 : 30_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [reload, sending]);

  const openComposer = useCallback((at: number | null = null, accountIds?: number[], opts?: { quick?: boolean }) => {
    setComposer({ at, accountIds: accountIds ?? (channel ? [channel] : []), nonce: Date.now(), quick: opts?.quick });
  }, [channel]);
  const editInComposer = useCallback((post: Post) => {
    setComposer({ at: post.scheduled_at, accountIds: [post.account_id], nonce: Date.now(), edit: post });
  }, []);
  const copyInComposer = useCallback((post: Post) => {
    setComposer({ at: null, accountIds: [post.account_id], nonce: Date.now(), copyFrom: post });
  }, []);
  const closeComposer = useCallback(() => setComposer(null), []);

  const value = useMemo(() => ({ accounts, posts, reload, channel, setChannel, composer, openComposer, editInComposer, copyInComposer, closeComposer, sendJob, setSendJob, notice, setNotice }),
    [accounts, posts, reload, channel, setChannel, composer, openComposer, editInComposer, copyInComposer, closeComposer, sendJob, notice]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDashboard(): DashboardState {
  const value = useContext(Ctx);
  if (!value) throw new Error('useDashboard must be used inside DashboardProvider');
  return value;
}

/** 腳本發文: due, and waiting for its browser to come and take it. It can still be edited or dropped. */
export function isWaitingForBrowser(post: Post): boolean {
  return post.platform === 'dcard' && post.status === 'scheduled' && post.scheduled_at <= Date.now() + 5_000;
}

/** Posting right now: being published, or due and waiting for the publisher to pick it up. */
export function isSending(post: Post): boolean {
  return post.status === 'publishing' || (post.status === 'scheduled' && post.platform !== 'dcard' && post.scheduled_at <= Date.now() + 5_000);
}

export const PLATFORM_NAME: Record<Platform, string> = { threads: 'Threads', instagram: 'Instagram', youtube: 'YouTube', dcard: 'Dcard' };
