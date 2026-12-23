'use client';

import { useRef, useState } from 'react';
import { uploadWithProgress } from '../upload';
import { guess, PIC_H, PIC_NAME, PIC_W, Picture, type PicData, type PicKind } from './picture-templates';

const SCALE = 0.3;

/** Noto Sans TC with just these characters, inlined (the 圖卡 font route). '' = the system font. */
async function fontCss(text: string): Promise<string> {
  const res = await fetch('/api/cards/font', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }).catch(() => null);
  return res?.ok ? res.text() : '';
}

/** 做圖: pick a template, fill it in (a guess from the post to start), and the PNG becomes one of the post's pictures. */
export function PictureMaker({ text, sign, onAdd, onClose }: { text: string; sign: string; onAdd: (name: string) => void; onClose: () => void }) {
  const [data, setData] = useState<PicData>(() => guess('code', text, sign));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const full = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<PicData>) => setData({ ...data, ...patch });

  const add = async () => {
    if (!full.current) return;
    setBusy(true); setError('');
    try {
      const css = await fontCss(Object.values(data).join('') + '示意畫面0123456789');
      let style = document.getElementById('pic-font-face');
      if (!style) { style = document.createElement('style'); style.id = 'pic-font-face'; document.head.appendChild(style); }
      style.textContent = css;
      await document.fonts.ready;
      const { toBlob } = await import('html-to-image');
      const blob = await toBlob(full.current, { width: PIC_W, height: PIC_H, pixelRatio: 1, fontEmbedCSS: css, skipFonts: !css, cacheBust: false });
      if (!blob) throw new Error('轉圖失敗');
      const r = await uploadWithProgress(new File([blob], `pic-${data.kind}-${blob.size}.png`, { type: 'image/png' }), () => undefined);
      if (!r.ok || !r.data.name) throw new Error(r.data.error || '上傳失敗');
      onAdd(r.data.name);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : '做圖失敗');
    } finally {
      setBusy(false);
    }
  };

  const field = (label: string, key: 'title' | 'body' | 'left' | 'right', rows = 1, hint = '') => (
    <label className="is-wide">{label}
      {rows > 1 ? <textarea value={data[key]} rows={rows} placeholder={hint} onChange={e => set({ [key]: e.target.value })} />
        : <input type="text" value={data[key]} placeholder={hint} onChange={e => set({ [key]: e.target.value })} />}
    </label>
  );

  return (
    <div className="pic-maker">
      <div className="pic-maker__form">
        <div className="compose-segment" role="group" aria-label="樣式">
          {(Object.keys(PIC_NAME) as PicKind[]).map(k => (
            <button key={k} type="button" aria-pressed={data.kind === k} className={data.kind === k ? 'is-on' : ''} onClick={() => setData({ ...guess(k, text, sign), mock: data.mock })}>{PIC_NAME[k]}</button>
          ))}
        </div>
        {data.kind === 'code' && <>{field('標題', 'title')}{field('程式碼', 'body', 6)}{field('底下一句話', 'right', 1, '可空白')}</>}
        {data.kind === 'quote' && <>{field('大字', 'body', 3)}{field('小字', 'title', 1, '可空白')}</>}
        {data.kind === 'steps' && <>{field('標題', 'title')}{field('步驟（一行一步，最多 6 步）', 'body', 6)}</>}
        {data.kind === 'compare' && <>{field('標題', 'title')}{field('以前（一行一點）', 'left', 4)}{field('現在（一行一點）', 'right', 4)}{field('結論', 'body', 1, '可空白')}</>}
        <label className="is-wide">署名<input type="text" value={data.sign} onChange={e => set({ sign: e.target.value })} /></label>
        <label className="lib-check"><input type="checkbox" checked={data.mock} onChange={e => set({ mock: e.target.checked })} />標「示意畫面」（數據或畫面是假的、模擬的，一定要勾）</label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="lib-edit__actions">
          <button type="button" disabled={busy} onClick={onClose}>取消</button>
          <button type="button" className="bg-black" disabled={busy} onClick={() => void add()}>{busy ? '做圖中…' : '加進這篇'}</button>
        </div>
      </div>
      <div className="pic-maker__preview" style={{ width: PIC_W * SCALE, height: PIC_H * SCALE }} aria-label="預覽">
        <div style={{ transform: `scale(${SCALE})`, transformOrigin: 'top left' }}><Picture data={data} /></div>
      </div>
      {/* the full-size page the PNG is taken from */}
      <div aria-hidden="true" style={{ position: 'fixed', left: -20000, top: 0, pointerEvents: 'none' }}>
        <div ref={full}><Picture data={data} /></div>
      </div>
    </div>
  );
}
