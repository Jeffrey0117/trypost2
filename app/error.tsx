'use client';

import { useEffect, useState } from 'react';
import { reloadOnce } from './reload-once';

// Any page that fails to render: reload once by itself (usually an open tab meeting a fresh deploy), then ask.
export default function PageError({ reset }: { error: Error; reset: () => void }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => { const t = setTimeout(() => { if (!reloadOnce()) setAsking(true); }, 0); return () => clearTimeout(t); }, []);
  if (!asking) return <div className="p-6 text-gray-500">重新載入中…</div>;
  return (
    <div className="p-6">
      <h2 className="mb-2">這頁沒載入成功</h2>
      <p className="mb-4 text-sm text-gray-500">剛好在更新的話會這樣，重新整理一次通常就好了。</p>
      <div className="flex gap-2">
        <button type="button" className="bg-black px-4 py-2 text-sm" onClick={() => window.location.reload()}>重新整理</button>
        <button type="button" className="px-4 py-2 text-sm" onClick={reset}>再試一次</button>
      </div>
    </div>
  );
}
