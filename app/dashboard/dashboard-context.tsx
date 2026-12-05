'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

// TryPost-style shell state: the sidebar lists channels (accounts), picking one filters the posts view,
// and "新增貼文" opens the full-screen composer from anywhere.
export type Platform = 'threads' | 'instagram';
export interface Account { id: number; username: string; platform: Platform; expires_at: number | null; display_name?: string; avatar_url?: string }
export type PostStatus = 'scheduled' | 'publishing' | 'posted' | 'failed' | 'unknown';
export interface Post {
  id: number;
  account_id: number;
  username: string | null;
  platform: Platform | null;
  text: string;
  media: string[];
  scheduled_at: number;
  status: PostStatus;
  threads_url: string | null;
  error: string | null;
  posted_at: number | null;
}
export type PostsView = 'calendar' | 'list';
export interface SendJob { ids: number[]; kind: 'text' | 'image' | 'video'; startedAt: number }
export interface ComposerRequest { at: number | null; accountIds: number[]; nonce: number }

interface DashboardState {
  accounts: Account[] | null;
  posts: Post[];
  reload: () => Promise<void>;
  channel: number | null;
  setChannel: (id: number | null) => void;
  composer: ComposerRequest | null;
  openComposer: (at?: number | null, accountIds?: number[]) => void;
  closeComposer: () => void;
  view: PostsView;
  sendJob: SendJob | null;
  setSendJob: (job: SendJob | null) => void;
  setView: (view: PostsView) => void;
  notice: string;
  setNotice: (message: string) => void;
}

const Ctx = createContext<DashboardState | null>(null);

export function DashboardProvider({ children }: { children: React.ReactNode }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [channel, setChannel] = useState<number | null>(null);
  const [composer, setComposer] = useState<ComposerRequest | null>(null);
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<PostsView>('calendar');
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

  const openComposer = useCallback((at: number | null = null, accountIds?: number[]) => {
    setComposer({ at, accountIds: accountIds ?? (channel ? [channel] : []), nonce: Date.now() });
  }, [channel]);
  const closeComposer = useCallback(() => setComposer(null), []);

  const value = useMemo(() => ({ accounts, posts, reload, channel, setChannel, composer, openComposer, closeComposer, view, setView, sendJob, setSendJob, notice, setNotice }),
    [accounts, posts, reload, channel, composer, openComposer, closeComposer, view, sendJob, notice]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDashboard(): DashboardState {
  const value = useContext(Ctx);
  if (!value) throw new Error('useDashboard must be used inside DashboardProvider');
  return value;
}

/** Posting right now: being published, or due and waiting for the publisher to pick it up. */
export function isSending(post: Post): boolean {
  return post.status === 'publishing' || (post.status === 'scheduled' && post.scheduled_at <= Date.now() + 5_000);
}

export const PLATFORM_NAME: Record<Platform, string> = { threads: 'Threads', instagram: 'Instagram' };
