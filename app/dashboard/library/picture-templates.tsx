import type { CSSProperties, ReactNode } from 'react';

// 生圖 templates: plain HTML/CSS pages, 1080×1350 (IG 4:5, fine on Threads), turned into PNG by the browser.
// Pictures carry information (code, steps, before/after, a claim), not decoration. 示意 stamps a label on
// anything made up, so a mock never passes for a real result.

export const PIC_W = 1080, PIC_H = 1350;
export type PicKind = 'code' | 'quote' | 'steps' | 'compare';
export const PIC_NAME: Record<PicKind, string> = { code: '程式碼卡片', quote: '黑底白字觀點', steps: '步驟流程圖', compare: '以前 vs 現在' };

export interface PicData { kind: PicKind; title: string; body: string; left: string; right: string; mock: boolean; sign: string }

const FONT = "'Noto Sans TC', system-ui, sans-serif";
const MONO = "ui-monospace, 'Cascadia Code', Consolas, Menlo, monospace";
const page = (bg: string, color: string): CSSProperties => ({
  width: PIC_W, height: PIC_H, background: bg, color, fontFamily: FONT, position: 'relative', overflow: 'hidden',
  display: 'flex', flexDirection: 'column', padding: '110px 96px 120px', boxSizing: 'border-box',
});
const lines = (s: string) => s.split('\n').map(l => l.trim()).filter(Boolean);
/** Long text gets smaller type so it still fits. */
const fit = (text: string, big: number, small: number, at: number) => (text.length > at ? small : big);

function Footer({ data, color }: { data: PicData; color: string }) {
  return (
    <>
      {data.sign && <div style={{ position: 'absolute', left: 96, bottom: 56, fontSize: 30, fontWeight: 700, color, opacity: 0.75 }}>{data.sign}</div>}
      {data.mock && <div style={{ position: 'absolute', right: 56, top: 48, padding: '10px 22px', borderRadius: 999, background: '#f5c400', color: '#111', fontSize: 28, fontWeight: 900 }}>示意畫面</div>}
    </>
  );
}

function Title({ children, color }: { children: ReactNode; color: string }) {
  return <div style={{ fontSize: 60, fontWeight: 900, lineHeight: 1.25, color, marginBottom: 56 }}>{children}</div>;
}

export function Picture({ data }: { data: PicData }) {
  if (data.kind === 'code') {
    return (
      <div style={page('#f3f1ea', '#141414')}>
        {data.title && <Title color="#141414">{data.title}</Title>}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <div style={{ borderRadius: 28, background: '#1b1d23', boxShadow: '0 30px 60px rgba(0,0,0,.18)', overflow: 'hidden' }}>
          <div style={{ display: 'flex', gap: 14, padding: '26px 30px' }}>
            {['#ff5f57', '#febc2e', '#28c840'].map(c => <span key={c} style={{ width: 22, height: 22, borderRadius: 999, background: c }} />)}
          </div>
          <pre style={{ margin: 0, padding: '10px 44px 48px', color: '#e8e6df', fontFamily: MONO, fontSize: fit(data.body, 38, 28, 260), lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{data.body}</pre>
        </div>
        {data.right && <div style={{ marginTop: 52, fontSize: 40, fontWeight: 700, lineHeight: 1.45 }}>{data.right}</div>}
        </div>
        <Footer data={data} color="#141414" />
      </div>
    );
  }
  if (data.kind === 'quote') {
    const text = data.body || data.title;
    return (
      <div style={{ ...page('#0d0d0d', '#fafafa'), justifyContent: 'center' }}>
        <div style={{ fontSize: fit(text, 84, 58, 70), fontWeight: 900, lineHeight: 1.35, whiteSpace: 'pre-wrap' }}>{text}</div>
        {data.body && data.title && <div style={{ marginTop: 56, fontSize: 36, fontWeight: 500, opacity: 0.6 }}>{data.title}</div>}
        <Footer data={data} color="#fafafa" />
      </div>
    );
  }
  if (data.kind === 'steps') {
    const steps = lines(data.body).slice(0, 6);
    const size = steps.length > 4 ? 36 : 42;
    return (
      <div style={page('#eef3ff', '#10182b')}>
        {data.title && <Title color="#10182b">{data.title}</Title>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18, flex: 1, justifyContent: 'center' }}>
          {steps.map((s, n) => (
            <div key={n} style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 28, padding: '26px 34px', borderRadius: 24, background: '#fff', border: '3px solid #10182b' }}>
                <span style={{ flex: 'none', display: 'grid', placeItems: 'center', width: 64, height: 64, borderRadius: 999, background: '#2f5bff', color: '#fff', fontSize: 34, fontWeight: 900 }}>{n + 1}</span>
                <span style={{ fontSize: size, fontWeight: 700, lineHeight: 1.35 }}>{s}</span>
              </div>
              {n < steps.length - 1 && <div style={{ alignSelf: 'flex-start', marginLeft: 62, fontSize: 34, lineHeight: 1, color: '#2f5bff' }}>↓</div>}
            </div>
          ))}
        </div>
        <Footer data={data} color="#10182b" />
      </div>
    );
  }
  const side = (label: string, text: string, bg: string, color: string) => (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 24, padding: '40px 36px', borderRadius: 28, background: bg, color }}>
      <div style={{ fontSize: 40, fontWeight: 900 }}>{label}</div>
      {lines(text).map((l, n) => <div key={n} style={{ fontSize: fit(text, 38, 30, 160), fontWeight: 500, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{l}</div>)}
    </div>
  );
  return (
    <div style={page('#f7f4ee', '#151515')}>
      {data.title && <Title color="#151515">{data.title}</Title>}
      <div style={{ display: 'flex', gap: 28, flex: 1 }}>
        {side('以前', data.left, '#e4ded2', '#4a4640')}
        {side('現在', data.right, '#151515', '#f7f4ee')}
      </div>
      {data.body && <div style={{ marginTop: 44, fontSize: 40, fontWeight: 700, lineHeight: 1.45 }}>{data.body}</div>}
      <Footer data={data} color="#151515" />
    </div>
  );
}

/** A first guess from the post: code in backticks or code-looking lines, its first line as the claim. */
export function guess(kind: PicKind, text: string, sign: string): PicData {
  const all = lines(text).filter(l => !/^【.+】$/.test(l));
  const fenced = /```[\w-]*\n?([\s\S]*?)```/.exec(text)?.[1] ?? /`([^`\n]+)`/.exec(text)?.[1];
  // code lines: code-looking and without Chinese (a sentence that mentions clamp() is not code)
  const codeish = all.filter(l => !/\p{Script=Han}/u.test(l) && /[{};=<>:]|^\s*(const|let|import|function|npm|npx|git)\b/.test(l));
  const head = all[0] ?? '';
  const base = { kind, title: '', body: '', left: '', right: '', mock: false, sign };
  if (kind === 'code') return { ...base, title: head.slice(0, 40), body: (fenced ?? codeish.join('\n')).trim() };
  if (kind === 'quote') return { ...base, body: all.slice(0, 2).join('\n').slice(0, 90) };
  if (kind === 'steps') return { ...base, title: head.slice(0, 40), body: all.slice(1, 6).map(l => l.slice(0, 40)).join('\n') };
  return { ...base, title: head.slice(0, 40) };
}
