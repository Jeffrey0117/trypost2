// 圖卡輪播的版面 (1080×1350, IG 4:5): same look as the XCard userscript's 輪播, so a card made here
// and one downloaded on x.com match. Pages are plain DOM built into a hidden host, then measured and
// split so each page is filled evenly. Exported to PNG with html2canvas.
import type { CardData } from '@/lib/cards';

export const PAGE_W = 1080;
export const PAGE_H = 1350;

export const CAROUSEL_CSS = `
.xcr-host{position:fixed;left:-30000px;top:0;pointer-events:none}
.xcr-page{width:1080px;height:1350px;background:#E9EDF0;color:#1D2733;padding:80px 88px 0;
  display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;
  font-family:'Noto Sans TC',system-ui,sans-serif;text-align:left;line-height:normal;letter-spacing:normal}
.xcr-page *{box-sizing:border-box;margin:0;padding:0}
.xcr-host{font-size:16px}
.xcr-content{flex:1;display:flex;flex-direction:column;justify-content:center;min-height:0}
.xcr-head,.xcr-foot{display:flex;justify-content:space-between;align-items:center;font-size:24px;color:#6B7785}
.xcr-series{font-weight:700;font-size:28px;color:#1D2733}
.xcr-foot{height:110px;border-top:1px solid #C9D1D8}
.xcr-h1{font-weight:900;font-size:64px;line-height:1.35;margin-top:64px}
.xcr-x{background:#000;color:#E7E9EA;border-radius:28px;padding:40px 44px;box-shadow:0 24px 60px rgba(29,39,51,.18)}
.xcr-who{display:flex;align-items:center;gap:16px;margin-bottom:14px}
.xcr-av{width:64px;height:64px;border-radius:50%;overflow:hidden;background:#333;flex:none;
  display:flex;align-items:center;justify-content:center;font-weight:700;font-size:26px;color:#E7E9EA}
.xcr-av img{width:100%;height:100%;display:block}
.xcr-name{font-size:28px;font-weight:700;color:#E7E9EA}
.xcr-handle{font-size:21px;color:#71767B}
.xcr-likes{margin-left:auto;font-size:22px;color:#71767B}
.xcr-zh{font-size:40px;line-height:1.55;font-weight:700;color:#E7E9EA}
.xcr-opzh{font-size:44px}
.xcr-meta{margin-top:26px;padding-top:22px;border-top:1px solid #2F3336;color:#71767B;font-size:22px;display:flex;gap:36px}
.xcr-xl{padding:12px 44px}
.xcr-r{padding:30px 0;border-bottom:1px solid #2F3336}
.xcr-r:last-child{border-bottom:none}
.xcr-r .xcr-zh{padding-left:80px;font-size:36px}
.xcr-reply{margin:26px 0 0 27px;padding-left:47px;border-left:2px solid #2F3336}
.xcr-page.xcr-board{background:#1E2633;color:#EDF0E6}
.xcr-board .xcr-series{color:#EDF0E6}
.xcr-board .xcr-head,.xcr-board .xcr-foot{color:#8C97A8}
.xcr-board .xcr-foot{border-top-color:#333E4F}
.xcr-h2{font-weight:900;font-size:52px;margin-bottom:44px}
.xcr-note{font-size:33px;line-height:1.8;margin-bottom:32px;font-weight:500}
.xcr-note:last-child{margin-bottom:0}
.xcr-note b{font-weight:700;color:#fff}
.xcr-page mark{color:#1D2733;font-weight:700;padding:0 .15em;margin:0 .05em;white-space:nowrap;
  border-radius:.2em .5em .3em .45em;
  background:linear-gradient(100deg,rgba(255,226,82,.75) 0%,rgba(255,228,92,.97) 6%,rgba(255,232,105,.92) 94%,rgba(255,226,82,.6) 100%)}
`;

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
/** **重點** → 螢光筆; <b>名字</b> kept */
const rich = (s: unknown) => esc(s).replace(/&lt;(\/?)b&gt;/g, '<$1b>').replace(/\*\*(.+?)\*\*/g, '<mark>$1</mark>');

function makePage(host: HTMLElement, d: CardData, inner: string, cls = ''): HTMLElement {
  const el = document.createElement('div');
  el.className = `xcr-page ${cls}`;
  el.innerHTML = `<div class="xcr-head"><span class="xcr-series">${esc(d.series)}</span><span class="xcr-num"></span></div>
    <div class="xcr-content"><div class="xcr-wrap">${inner}</div></div>
    <div class="xcr-foot"><span>${esc(d.source)}</span><span class="xcr-swipe"></span></div>`;
  host.appendChild(el);
  return el;
}

/** Measure every block, then use the fewest pages that fit, spread evenly. */
function pack(host: HTMLElement, d: CardData, heading: string, blocks: string[], cls: string, maxPer: number, open = '', close = '') {
  if (!blocks.length) return;
  const probe = makePage(host, d, `${heading}${open}${blocks.join('')}${close}`, cls);
  const content = probe.querySelector('.xcr-content') as HTMLElement;
  const wrap = probe.querySelector('.xcr-wrap') as HTMLElement;
  const headH = heading ? (wrap.firstElementChild as HTMLElement).offsetHeight + 44 : 0;
  const avail = content.clientHeight - headH - (open ? 100 : 0);
  const kids = open ? [...(wrap.querySelector('.xcr-xl') as HTMLElement).children] : [...wrap.children].slice(heading ? 1 : 0);
  const hs = kids.map(e => (e as HTMLElement).offsetHeight + parseFloat(getComputedStyle(e).marginBottom || '0') + 4);
  probe.remove();
  const total = hs.reduce((a, b) => a + b, 0);
  const fit = (g: number[]) => g.reduce((a, i) => a + hs[i], 0) <= avail && g.length <= maxPer;
  let best: number[][] | null = null;
  for (let k = 1; k <= hs.length && !best; k++) {
    const target = total / k;
    const out: number[][] = [];
    let cur: number[] = [];
    let h = 0;
    hs.forEach((x, i) => {
      if (cur.length && out.length < k - 1 && (h + x > avail || cur.length >= maxPer || h + x / 2 > target)) { out.push(cur); cur = []; h = 0; }
      cur.push(i); h += x;
    });
    out.push(cur);
    if (out.every(fit)) best = out;
  }
  (best ?? hs.map((_, i) => [i])).forEach(g => makePage(host, d, `${heading}${open}${g.map(i => blocks[i]).join('')}${close}`, cls));
}

/** All pages, in order: cover (the post + title) → 這篇在說什麼 → replies → 留言在笑什麼. */
export function buildPages(d: CardData, host: HTMLElement): HTMLElement[] {
  host.textContent = '';
  const who = (p: { name: string; handle: string; likes: string | null }, showLikes = true) => {
    const h = (p.handle || '').replace('@', '');
    const a = d.avatars?.[h];
    return `<div class="xcr-who"><div class="xcr-av">${a ? `<img src="${esc(a)}">` : esc((h[0] || '?').toUpperCase())}</div>
      <div><div class="xcr-name">${esc(p.name)}</div><div class="xcr-handle">${esc(p.handle)}</div></div>
      ${showLikes && p.likes ? `<div class="xcr-likes">♥ ${esc(p.likes)}</div>` : ''}</div>`;
  };
  const op = d.op;
  makePage(host, d, `<div class="xcr-x">${who(op, false)}<div class="xcr-zh xcr-opzh">${rich(op.zh)}</div>
    <div class="xcr-meta">${op.time ? `<span>${esc(op.time)}</span>` : ''}${op.likes ? `<span>♥ ${esc(op.likes)}</span>` : ''}${op.views ? `<span>${esc(op.views)}</span>` : ''}</div></div>
    ${d.title ? `<div class="xcr-h1">${rich(d.title)}</div>` : ''}`);
  const board = (sec: { heading: string; notes: string[] }) => {
    const notes = sec.notes.filter(n => n.trim());
    if (notes.length) pack(host, d, `<div class="xcr-h2">${esc(sec.heading)}</div>`, notes.map(n => `<p class="xcr-note">${rich(n)}</p>`), 'xcr-board', 99);
  };
  if (d.explain[0]) board(d.explain[0]);
  const blocks = d.replies.map(r => `<div class="xcr-r">${who(r)}<div class="xcr-zh">${rich(r.zh)}</div>
    ${r.reply ? `<div class="xcr-reply">${who(r.reply)}<div class="xcr-zh">${rich(r.reply.zh)}</div></div>` : ''}</div>`);
  pack(host, d, '', blocks, '', 4, '<div class="xcr-x xcr-xl">', '</div>');
  d.explain.slice(1).forEach(board);

  const pages = [...host.querySelectorAll<HTMLElement>('.xcr-page')];
  pages.forEach((p, i) => {
    (p.querySelector('.xcr-num') as HTMLElement).textContent = `${i + 1}／${pages.length}`;
    (p.querySelector('.xcr-swipe') as HTMLElement).textContent = i < pages.length - 1 ? '往左滑' : (d.sign || 'PooPi');
  });
  return pages;
}

/** Wait for the Chinese font so measuring and export use the real glyphs. */
export async function loadFonts(d: CardData) {
  try {
    const text = JSON.stringify({ ...d, avatars: {} });
    await Promise.all(['500', '700', '900'].map(w => document.fonts.load(`${w} 40px "Noto Sans TC"`, text)));
    await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 3000))]);
  } catch { /* system font then */ }
}
