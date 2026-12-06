'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Plus } from 'lucide-react';
import { useDashboard } from '../dashboard-context';
import { PostList, PostsStatus, splitPosts } from '../post-list';

// /dashboard/history — every account's posts in one list. ?show=failed: only the ones that need a look (failed or unsure).
function AllPosts() {
  const { accounts, posts, openComposer } = useDashboard();
  const onlyFailed = useSearchParams().get('show') === 'failed';
  if (accounts === null) return <div className="p-6 text-gray-500">載入中…</div>;
  const { upcoming, history } = splitPosts(posts);
  const failed = history.filter(p => p.status === 'failed' || p.status === 'unknown');
  return (
    <div className="p-6">
      <div className="posts-head">
        <h1 className="posts-head__title">{onlyFailed ? '要處理的貼文' : '貼文紀錄'}</h1>
        <div className="posts-head__right">
          <button type="button" className="flex items-center gap-1.5 bg-black px-4 py-2 text-sm" onClick={() => openComposer()}><Plus className="h-4 w-4" />發布貼文</button>
        </div>
      </div>
      {onlyFailed ? (
        <>
          <p className="mb-4 text-sm text-gray-500">原因寫在每篇底下，可以重新發或刪掉。<Link href="/dashboard/history" className="underline">看全部貼文</Link></p>
          <PostList posts={failed} empty="沒有要處理的，都正常" showAccount />
        </>
      ) : (
        <>
          <PostsStatus posts={posts} />
          <h2 className="mb-3">排程中 <span className="text-gray-400">{upcoming.length || ''}</span></h2>
          <PostList posts={upcoming} empty="沒有排程中的貼文" />
          <h2 className="mb-3 mt-8">紀錄</h2>
          <PostList posts={history} empty="還沒有發過" />
        </>
      )}
    </div>
  );
}

export default function AllPostsPage() {
  return <Suspense fallback={<div className="p-6 text-gray-500">載入中…</div>}><AllPosts /></Suspense>;
}
