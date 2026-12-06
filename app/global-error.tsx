'use client';

import { useEffect, useState } from 'react';
import { reloadOnce } from './reload-once';

// The whole app failed (even the layout): same as app/error.tsx, with its own <html>.
export default function GlobalError() {
  const [asking, setAsking] = useState(false);
  useEffect(() => { const t = setTimeout(() => { if (!reloadOnce()) setAsking(true); }, 0); return () => clearTimeout(t); }, []);
  return (
    <html lang="zh-Hant-TW">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: 32, color: '#1c1c1e' }}>
        {asking ? (
          <>
            <h2>這頁沒載入成功</h2>
            <p style={{ color: '#6e6e73' }}>剛好在更新的話會這樣，重新整理一次通常就好了。</p>
            <button type="button" onClick={() => window.location.reload()} style={{ padding: '8px 16px', borderRadius: 8, border: 0, background: '#1c1c1e', color: '#fff' }}>重新整理</button>
          </>
        ) : <p style={{ color: '#6e6e73' }}>重新載入中…</p>}
      </body>
    </html>
  );
}
