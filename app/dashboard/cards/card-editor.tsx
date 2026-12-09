'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Send, Sparkles } from 'lucide-react';
import type { CardData } from '@/lib/cards';
import { askConfirm } from '../confirm-dialog';
import { useDashboard, type Post } from '../dashboard-context';
import { uploadWithProgress } from '../upload';
import { buildPages, CAROUSEL_CSS, loadFonts, PAGE_H, PAGE_W } from './carousel';

// One 圖卡 opened: the carousel pages, the caption, and 排進貼文 (pages → PNG → the normal composer).

const THUMB = 0.22;
const IG_MAX = 10;
// characters on every page that are not in the card's own text
const FIXED_TEXT = '0123456789／往左滑♥次瀏覽PooPi';

function useCarouselStyle() {
  useEffect(() => {
    if (document.getElementById('xcr-style')) return;
    const style = document.createElement('style');
    style.id = 'xcr-style';
    style.textContent = CAROUSEL_CSS;
    document.head.appendChild(style);
  }, []);
}

/** Noto Sans TC with just this card's characters, inlined (see /api/cards/font). '' = use the system font. */
async function fontCss(data: CardData): Promise<string> {
  const text = JSON.stringify({ ...data, avatars: {} }) + FIXED_TEXT;
  const res = await fetch('/api/cards/font', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }).catch(() => null);
  if (!res?.ok) return '';
  const css = await res.text();
  let el = document.getElementById('xcr-font-face');
  if (!el) {
    el = document.createElement('style');
    el.id = 'xcr-font-face';
    document.head.appendChild(el);
  }
  el.textContent = css;
  return css;
}

/** The browser draws the page itself (SVG foreignObject), so text and highlights land exactly as on screen. */
async function pageToPng(page: HTMLElement, embedCss: string): Promise<Blob> {
  const { toBlob } = await import('html-to-image');
  const blob = await toBlob(page, { width: PAGE_W, height: PAGE_H, pixelRatio: 1, fontEmbedCSS: embedCss, skipFonts: !embedCss, cacheBust: false });
  if (!blob) throw new Error('轉圖失敗');
  return blob;
}

export function CardEditor({ id, sourceUrl, status, error, onChanged, onRemove }: {
  id: number; sourceUrl: string; status: string; error: string; onChanged: () => void; onRemove: () => void;
}) {
  useCarouselStyle();
  const { accounts, copyInComposer } = useDashboard();
  const [data, setData] = useState<CardData | null>(null);
  const [json, setJson] = useState('');
  const [work, setWork] = useState('');
  const [problem, setProblem] = useState('');
  const host = useRef<HTMLDivElement | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const pages = useRef<HTMLElement[]>([]);
  const embedCss = useRef('');
  const [count, setCount] = useState(0);

  const fetchCard = useCallback(async () => {
    const res = await fetch(`/api/cards/${id}`).catch(() => null);
    if (!res?.ok) { setProblem('讀不到這張圖卡'); return; }
    const card = (await res.json()).card as { data: CardData };
    setData(card.data);
    setJson(JSON.stringify({ ...card.data, avatars: undefined }, null, 2));
  }, [id]);
  // reload when AI finishes (the list polls and hands the new status down)
  useEffect(() => { const t = setTimeout(() => { void fetchCard(); }, 0); return () => clearTimeout(t); }, [fetchCard, status]);

  // the hidden place pages are laid out in (outside React; measured with real fonts)
  useEffect(() => {
    const el = document.createElement('div');
    el.className = 'xcr-host';
    document.body.appendChild(el);
    host.current = el;
    return () => { el.remove(); host.current = null; };
  }, []);

  useEffect(() => {
    if (!data || !host.current) return;
    let stop = false;
    void (async () => {
      embedCss.current = await fontCss(data);
      await loadFonts(data);
      if (stop || !host.current || !strip.current) return;
      pages.current = buildPages(data, host.current);
      setCount(pages.current.length);
      strip.current.textContent = '';
      for (const p of pages.current) {
        const box = document.createElement('div');
        box.className = 'cards-thumb';
        box.style.width = `${PAGE_W * THUMB}px`;
        box.style.height = `${PAGE_H * THUMB}px`;
        const clone = p.cloneNode(true) as HTMLElement;
        clone.style.transform = `scale(${THUMB})`;
        clone.style.transformOrigin = '0 0';
        box.appendChild(clone);
        strip.current.appendChild(box);
      }
    })();
    return () => { stop = true; };
  }, [data]);

  const save = async (next: CardData) => {
    setData(next);
    const res = await fetch(`/api/cards/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: next }) }).catch(() => null);
    if (!res?.ok) setProblem('沒存到，再試一次');
    else { setProblem(''); onChanged(); }
  };

  const applyJson = () => {
    if (!data) return;
    try {
      const parsed = JSON.parse(json) as CardData;
      void save({ ...parsed, avatars: data.avatars });
    } catch {
      setProblem('文字格式有地方壞掉了 (JSON)');
    }
  };

  const rewrite = async () => {
    const res = await fetch(`/api/cards/${id}`, { method: 'POST' }).catch(() => null);
    if (!res?.ok) setProblem('AI 沒開始寫，再按一次');
    onChanged();
  };

  const toPngs = async (): Promise<Blob[]> => {
    const out: Blob[] = [];
    for (let i = 0; i < pages.current.length; i++) {
      setWork(`轉圖 ${i + 1}/${pages.current.length}`);
      out.push(await pageToPng(pages.current[i], embedCss.current));
    }
    return out;
  };

  const download = async () => {
    try {
      const pngs = await toPngs();
      pngs.forEach((b, i) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = `card-${id}-${String(i + 1).padStart(2, '0')}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : '轉圖失敗');
    } finally {
      setWork('');
    }
  };

  // 排進貼文: the pages become the post's images, the caption its text; pick accounts/time in the usual window
  const ig = accounts?.find(a => a.platform === 'instagram');
  const target = ig ?? accounts?.find(a => a.platform === 'threads');
  const schedule = async () => {
    if (!data || !target) return;
    if (count > IG_MAX && !(await askConfirm(`IG 一篇最多 ${IG_MAX} 張，這張圖卡有 ${count} 頁，只會用前 ${IG_MAX} 頁。`, { title: '頁數太多', ok: '照樣排' }))) return;
    try {
      const pngs = (await toPngs()).slice(0, IG_MAX);
      const names: string[] = [];
      for (let i = 0; i < pngs.length; i++) {
        setWork(`上傳 ${i + 1}/${pngs.length}`);
        const r = await uploadWithProgress(new File([pngs[i]], `card-${id}-${i + 1}.png`, { type: 'image/png' }), () => {});
        if (!r.ok || !r.data.name) throw new Error(r.data.error || '上傳失敗');
        names.push(r.data.name);
      }
      const draft: Post = {
        id: 0, account_id: target.id, username: target.username, platform: target.platform,
        text: data.caption, media: names, scheduled_at: Date.now(), status: 'posted', threads_url: null, error: null, posted_at: null,
      };
      copyInComposer(draft);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : '沒排成');
    } finally {
      setWork('');
    }
  };

  if (!data) return <p className="mt-2 text-sm text-gray-500">{problem || '載入中…'}</p>;
  const writing = status === 'writing' || status === 'new';
  return (
    <div className="cards-editor">
      {writing && <p className="ar-hint">AI 正在寫中文、解讀和文案，大約一兩分鐘…</p>}
      {status === 'error' && <p role="alert" className="text-sm text-red-700">AI {error || '沒寫成'}</p>}
      <div ref={strip} className="cards-strip" />
      <label className="cards-label">標題 (封面大字，**重點** 會變螢光筆)
        <input className="saved-field" value={data.title} onChange={e => setData({ ...data, title: e.target.value })} onBlur={() => { void save(data); }} />
      </label>
      <label className="cards-label">文案
        <textarea className="saved-field" rows={5} value={data.caption} onChange={e => setData({ ...data, caption: e.target.value })} onBlur={() => { void save(data); }} />
      </label>
      <details className="cards-label">
        <summary>改每一頁的字</summary>
        <textarea className="saved-field cards-json" rows={14} spellCheck={false} value={json} onChange={e => setJson(e.target.value)} />
        <button type="button" className="post-pill mt-2" onClick={applyJson}>套用</button>
      </details>
      {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
      <div className="post-actions">
        <button type="button" className="post-pill" disabled={!!work || writing || !target} onClick={() => { void schedule(); }} title={target ? '' : '先連一個 IG 或 Threads 帳號'}>
          <Send className="h-3.5 w-3.5" />{work || `排進貼文 (${count} 頁)`}
        </button>
        <button type="button" className="post-pill" disabled={!!work} onClick={() => { void download(); }}><Download className="h-3.5 w-3.5" />下載圖片</button>
        <button type="button" className="post-pill" disabled={writing} onClick={() => { void rewrite(); }}><Sparkles className="h-3.5 w-3.5" />AI 重寫</button>
        {/^https:\/\/(x|twitter)\.com\//.test(sourceUrl) && <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="post-link">看原文</a>}
        <button type="button" className="post-link" onClick={() => { void askConfirm('只刪這張圖卡，原文不受影響。', { title: '刪掉這張圖卡？', ok: '刪掉', danger: true }).then(yes => { if (yes) onRemove(); }); }}>刪掉</button>
      </div>
    </div>
  );
}
