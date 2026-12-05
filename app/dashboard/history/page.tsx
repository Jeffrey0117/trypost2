'use client';

import { Plus } from 'lucide-react';
import { useDashboard } from '../dashboard-context';
import { PostList, PostsStatus, splitPosts } from '../post-list';

// /dashboard/history — every account's posts in one list.
export default function AllPostsPage() {
  const { accounts, posts, openComposer } = useDashboard();
  if (accounts === null) return <div className="p-6 text-gray-500">載入中…</div>;
  const { upcoming, history } = splitPosts(posts);
  return (
    <div className="p-6">
      <div className="posts-head">
        <h1 className="posts-head__title">貼文紀錄</h1>
        <div className="posts-head__right">
          <button type="button" className="flex items-center gap-1.5 bg-black px-4 py-2 text-sm" onClick={() => openComposer()}><Plus className="h-4 w-4" />發布貼文</button>
        </div>
      </div>
      <PostsStatus posts={posts} />
      <h2 className="mb-3">排程中 <span className="text-gray-400">{upcoming.length || ''}</span></h2>
      <PostList posts={upcoming} empty="沒有排程中的貼文" />
      <h2 className="mb-3 mt-8">紀錄</h2>
      <PostList posts={history} empty="還沒有發過" />
    </div>
  );
}
