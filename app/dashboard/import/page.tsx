'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { FileArchive, Loader2 } from 'lucide-react';
import { PLATFORM_NAME, useDashboard } from '../dashboard-context';
import { ChannelAvatar } from '../channel-avatar';
import { MediaThumb } from '../media-thumb';
import { LibraryPreview, type LibraryPost } from './library-preview';

// 匯入: a .zip of posts.md + pictures (lib/post-pack.ts) → look it over, pick the account, schedule it all.
// Posts without times go to the 內容庫 instead (library-preview.tsx).

type PackPost = { at: number; text: string; media: string[] };
type Preview = { account: string; platform: string; posts: PackPost[]; problems: string[] };

const DAY_MS = 86_400_000;
const TZ = 'Asia/Taipei';
const dayOf = (ms: number) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: TZ });
const timeOf = (ms: number) => new Date(ms).toLocaleTimeString('zh-TW', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });

const EXAMPLE = `# 2026-12-24
account: htmlcat_2026
## 07:00
image: none
第一篇的內容…
## 08:00
image: images/01.png
第二篇，附一張圖`;

const LIBRARY_EXAMPLE = `## POST-0001
topic: CSS
series: CSS 神招系列
series_number: 1
strategies: 系列識別, 降低門檻
content_type: evergreen
image: none
reply: 官方說明在這 https://…

【CSS 神招系列 #001】
正文…

---

## POST-0002
topic: GitHub
content_type: timely
verified: 2026-12-23
expires: 2027-01-31
source: https://github.com/…
image: images/02.png

正文…`;

export default function ImportPage() {
  const { accounts, reload } = useDashboard();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [library, setLibrary] = useState<LibraryPost[] | null>(null);
  const [doneAt, setDoneAt] = useState('/dashboard/history');
  const [accountId, setAccountId] = useState<number | null>(null);
  const [day, setDay] = useState('');
  const [busy, setBusy] = useState<'' | 'read' | 'send'>('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [now, setNow] = useState(0); // when the pack was read or re-dated, for the 'already past' check

  const read = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy('read'); setError(''); setDone(''); setPreview(null); setLibrary(null); setNow(Date.now());
    const form = new FormData();
    form.set('file', file);
    const res = await fetch('/api/import', { method: 'POST', body: form }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy('');
    if (input.current) input.current.value = '';
    if (!res?.ok) { setError(data.error || '讀不到這個檔案，再試一次'); return; }
    if (data.kind === 'library') { setLibrary(data.items as LibraryPost[]); return; }
    const pack = data as Preview;
    setPreview(pack);
    setDay(pack.posts.length ? dayOf(pack.posts[0].at) : '');
    const wanted = pack.account.toLowerCase();
    // a pack that names a platform never lands on the same name on another network
    const match = accounts?.find(a => a.username.toLowerCase() === wanted && (!pack.platform || a.platform === pack.platform));
    setAccountId(match?.id ?? null);
  };

  // 日期: move the whole pack to another day, keeping each post's time and the gaps between days
  const shift = preview?.posts.length && day ? Date.parse(`${day}T00:00:00+08:00`) - Date.parse(`${dayOf(preview.posts[0].at)}T00:00:00+08:00`) : 0;
  const posts = (preview?.posts ?? []).map(p => ({ ...p, at: p.at + (Number.isFinite(shift) ? Math.round(shift / DAY_MS) * DAY_MS : 0) }));
  const past = posts.filter(p => p.at < now).length;
  const account = accounts?.find(a => a.id === accountId);

  const send = async () => {
    if (!account || !posts.length || past || busy) return;
    setBusy('send'); setError('');
    const res = await fetch('/api/import', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: account.id, posts: posts.map(p => ({ at: p.at, text: p.text, media: p.media })) }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy('');
    if (!res?.ok) { setError(data.error || '沒排成功，再試一次'); return; }
    setDone(`已排進 ${PLATFORM_NAME[account.platform]} @${account.username}：${data.count} 篇`);
    setDoneAt('/dashboard/history');
    setPreview(null);
    void reload();
  };

  return (
    <div className="p-6">
      <div className="posts-head"><h1 className="posts-head__title">匯入</h1></div>
      <p className="ar-hint mb-4">別處寫好的貼文：一個 .md，有圖就和圖片壓成 zip，丟進來看過一遍。有寫時間的整包排程，沒寫時間的放進內容庫。</p>

      <button type="button" className="import-drop" disabled={!!busy}
        onClick={() => input.current?.click()}
        onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); void read(e.dataTransfer.files[0]); }}>
        {busy === 'read' ? <Loader2 className="h-6 w-6 animate-spin" /> : <FileArchive className="h-6 w-6" />}
        <span>{busy === 'read' ? '讀取中…' : '選 zip 或 posts.md（也可以拖進來）'}</span>
      </button>
      <input ref={input} type="file" accept=".zip,.md,.txt" hidden onChange={e => void read(e.target.files?.[0])} />

      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {done && <p className="mt-3 text-sm text-green-700">{done}。<Link href={doneAt} className="underline">{doneAt.endsWith('library') ? '去內容庫' : '看貼文紀錄'}</Link></p>}

      {library && <LibraryPreview posts={library} onDone={message => { setLibrary(null); setDoneAt('/dashboard/library'); setDone(message); }} />}

      {preview && (
        <div className="import-preview">
          {preview.problems.length > 0 && (
            <ul className="import-problems">{preview.problems.map(p => <li key={p}>{p}</li>)}</ul>
          )}
          <div className="import-controls">
            <label>帳號
              <select value={accountId ?? ''} onChange={e => setAccountId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">選一個帳號</option>
                {accounts?.filter(a => a.platform !== 'dcard').map(a => <option key={a.id} value={a.id}>{PLATFORM_NAME[a.platform]} @{a.username}</option>)}
              </select>
            </label>
            <label>日期
              <input type="date" value={day} onChange={e => { setDay(e.target.value); setNow(Date.now()); }} />
            </label>
            <button type="button" className="bg-black" disabled={!account || !posts.length || past > 0 || !!busy} onClick={() => void send()}>
              {busy === 'send' ? '排程中…' : `排進 ${posts.length} 篇`}
            </button>
          </div>
          {past > 0 && <p className="mb-3 text-sm text-red-700">有 {past} 篇的時間已經過了，把日期改晚一點。</p>}
          {account && <p className="import-who"><ChannelAvatar username={account.username} platform={account.platform} src={account.avatar_url} size={20} />@{account.username}</p>}
          <ol className="import-list">
            {posts.map((p, i) => (
              <li key={i} className={p.at < now ? 'is-past' : ''}>
                <time>{posts.length > 1 && dayOf(p.at) !== dayOf(posts[0].at) ? `${dayOf(p.at).slice(5)} ` : ''}{timeOf(p.at)}</time>
                <div>
                  <p>{p.text}</p>
                  {p.media.length > 0 && (
                    <div className="import-thumbs">{p.media.map(m => <MediaThumb key={m} name={m} />)}</div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      <details className="import-format">
        <summary>有指定時間：整包排程</summary>
        <pre>{EXAMPLE}</pre>
        <p>時間是台灣時間。「image:」放在時間下一行，none 或圖片路徑（多張用逗號隔開，路徑相對於 posts.md）。「account:」可省略，有寫就自動選好帳號。</p>
      </details>
      <details className="import-format">
        <summary>沒有時間：放進內容庫</summary>
        <pre>{LIBRARY_EXAMPLE}</pre>
        <p>欄位都可以省略，寫在標題下面、空一行之後就是正文，欄位不會發出去。時效文（timely）要有查證日期（verified）才會發，沒寫到期日就是查證後 30 天。</p>
        <p>只有正文也可以：每篇之間用一行 --- 隔開。一次最多 3,000 篇。</p>
      </details>
    </div>
  );
}
