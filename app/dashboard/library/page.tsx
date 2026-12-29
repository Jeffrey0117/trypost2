'use client';

import Link from 'next/link';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, PackageOpen, Tags } from 'lucide-react';
import { notNow } from '@/lib/library-pick';
import { passed } from '@/lib/library-checks';
import { PLATFORM_NAME, isMeta, useDashboard } from '../dashboard-context';
import { BulkBar } from './bulk-bar';
import { call, inLibrary, PAGE_SIZE, shortTime, STATE_NAME, type ItemPatch, type ItemState, type LibraryRow, type Page, type Term } from './client';
import { ItemEditor } from './item-editor';
import { RefillPanel } from './refill-panel';
import { TermsPanel } from './terms-panel';

// 內容庫: every post written ahead, as one sheet. Click the words to open a post; tick to change many at once.
type Filter = Record<'state' | 'topic' | 'strategy' | 'series' | 'account' | 'type' | 'image' | 'check' | 'similar' | 'origin' | 'material' | 'q', string>;
const EMPTY: Filter = { state: '', topic: '', strategy: '', series: '', account: '', type: '', image: '', check: '', similar: '', origin: '', material: '', q: '' };
/** ?material=3 / ?origin=ai, from the 素材庫 page */
const fromUrl = (): Filter => {
  if (typeof window === 'undefined') return EMPTY;
  const q = new URLSearchParams(window.location.search);
  return { ...EMPTY, material: q.get('material') ?? '', origin: q.get('origin') ?? '' };
};
const query = (f: Filter, more: Record<string, string>) => new URLSearchParams([...Object.entries(f), ...Object.entries(more)].filter(([, v]) => v)).toString();

export default function LibraryPage() {
  const { accounts, reload } = useDashboard();
  const usable = (accounts ?? []).filter(a => isMeta(a.platform));
  const [filter, setFilter] = useState<Filter>(fromUrl);
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Page | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [openId, setOpenId] = useState<number | null>(null);
  const [panel, setPanel] = useState<'' | 'refill' | 'terms'>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0); // something changed: the refill panel reads its counts again
  const latest = useRef(0);

  const load = useCallback(async () => {
    const turn = ++latest.current;
    const result = await call('GET', `/api/library?${query(filter, { page: String(page) })}`);
    if (turn !== latest.current) return; // a newer filter is already on its way
    if (result.error) { setNote(result.error); return; }
    setData(result as unknown as Page);
  }, [filter, page]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, filter.q ? 250 : 0); return () => clearTimeout(t); }, [load, filter.q]);

  const narrow = (change: Partial<Filter>) => { setFilter({ ...filter, ...change }); setPage(0); setPicked(new Set()); setOpenId(null); };
  const changed = async (message: string) => { setNote(message); setVersion(v => v + 1); await Promise.all([load(), reload()]); };

  const patch = async (ids: number[], change: ItemPatch): Promise<boolean> => {
    setBusy(true);
    const r = await call('PATCH', '/api/library', { ids, patch: change });
    setBusy(false);
    const said = [`改好 ${r.changed} 篇`, r.blocked ? `${r.blocked} 篇已經進佇列，沒動` : '', r.problem ? `還不能發：${r.problem}` : ''].filter(Boolean).join('；');
    await changed(r.error || said);
    return !r.error;
  };
  const recall = async () => {
    setBusy(true);
    const r = await call('PATCH', '/api/library', { ids: [...picked], action: 'recall' });
    setBusy(false);
    await changed(r.error || `收回 ${r.changed} 篇，先放在「暫停」`);
  };
  const remove = async () => {
    setBusy(true);
    const r = await call('DELETE', '/api/library', { ids: [...picked] });
    setBusy(false);
    setPicked(new Set());
    await changed(r.error || `刪掉 ${r.changed} 篇`);
  };
  const pickAll = async () => {
    const r = await call('GET', `/api/library?${query(filter, { ids: '1' })}`);
    if (!r.error) setPicked(new Set(r.ids as number[]));
  };

  if (!data) return <div className="p-6 text-gray-500">{note || '載入中…'}</div>;
  const { rows, total, counts, terms } = data;
  const all = Object.values(counts).reduce((n, c) => n + c, 0);
  const filtered = Object.values(filter).some(Boolean);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const names = (kind: Term['kind']) => terms.filter(t => t.kind === kind);
  const pagePicked = rows.length > 0 && rows.every(r => picked.has(r.id));
  const toggle = (ids: number[], on: boolean) => setPicked(prev => new Set(on ? [...prev, ...ids] : [...prev].filter(id => !ids.includes(id))));

  return (
    <div className="p-6">
      <div className="posts-head">
        <h1 className="posts-head__title">內容庫</h1>
        <div className="posts-head__right">
          <button type="button" className="lib-tool" aria-expanded={panel === 'refill'} onClick={() => setPanel(panel === 'refill' ? '' : 'refill')}><PackageOpen className="h-4 w-4" />自動補貨</button>
          <button type="button" className="lib-tool" aria-expanded={panel === 'terms'} onClick={() => setPanel(panel === 'terms' ? '' : 'terms')}><Tags className="h-4 w-4" />管理標籤</button>
          <Link href="/dashboard/import" className="lib-tool lib-tool--main">匯入文章</Link>
        </div>
      </div>
      {panel === 'refill' && <RefillPanel accounts={usable} version={version} onChanged={m => void changed(m)} />}
      {panel === 'terms' && <TermsPanel terms={terms} onChanged={m => void changed(m)} />}

      <div className="lib-states" role="group" aria-label="狀態">
        <button type="button" aria-pressed={!filter.state} onClick={() => narrow({ state: '' })}>全部 <span>{all}</span></button>
        {(Object.keys(STATE_NAME) as ItemState[]).filter(s => counts[s] > 0 || filter.state === s).map(s => (
          <button key={s} type="button" aria-pressed={filter.state === s} onClick={() => narrow({ state: s })}>{STATE_NAME[s]} <span>{counts[s]}</span></button>
        ))}
      </div>
      <div className="lib-filters">
        <input type="search" value={filter.q} placeholder="找正文、編號、來源" aria-label="搜尋" onChange={e => narrow({ q: e.target.value })} />
        {([['topic', '主題'], ['strategy', '策略'], ['series', '系列']] as const).map(([kind, label]) => (
          <select key={kind} value={filter[kind]} aria-label={label} onChange={e => narrow({ [kind]: e.target.value })}>
            <option value="">{label}</option><option value="-">（沒有{label}）</option>
            {names(kind).filter(t => t.used > 0 || t.name === filter[kind]).map(t => <option key={t.id} value={t.name}>{t.name}（{t.used}）</option>)}
          </select>
        ))}
        <select value={filter.account} aria-label="帳號" onChange={e => narrow({ account: e.target.value })}>
          <option value="">帳號</option>{usable.map(a => <option key={a.id} value={a.id}>{PLATFORM_NAME[a.platform]} @{a.username}</option>)}
        </select>
        <select value={filter.check ? 'todo' : filter.type} aria-label="類型" onChange={e => narrow(e.target.value === 'todo' ? { type: '', check: 'todo' } : { type: e.target.value, check: '' })}>
          <option value="">類型</option><option value="evergreen">常青</option><option value="timely">時效</option><option value="todo">時效，還沒查證</option>
        </select>
        <select value={filter.image} aria-label="圖片" onChange={e => narrow({ image: e.target.value })}>
          <option value="">圖片</option><option value="yes">有圖</option><option value="no">沒圖</option>
        </select>
        <select value={filter.origin} aria-label="來源" onChange={e => narrow({ origin: e.target.value })}>
          <option value="">匯入或 AI</option><option value="import">匯入的</option><option value="ai">AI 寫的</option>
        </select>
        <label className="lib-check"><input type="checkbox" checked={!!filter.similar} onChange={e => narrow({ similar: e.target.checked ? 'yes' : '' })} />很像別篇的</label>
        {filter.material && <button type="button" className="lib-link" onClick={() => narrow({ material: '' })}>只看素材 #{filter.material} 寫的 ✕</button>}
        {filtered && <button type="button" className="lib-link" onClick={() => narrow(EMPTY)}>清掉篩選</button>}
      </div>

      {picked.size > 0 && (
        <BulkBar count={picked.size} total={total} terms={terms} accounts={usable} busy={busy} onPatch={p => void patch([...picked], p)}
          onRecall={() => void recall()} onDelete={() => void remove()} onAll={() => void pickAll()} onClear={() => setPicked(new Set())} />
      )}
      <p role="status" className="matrix-note">{note}</p>

      {rows.length === 0 ? (
        <section className="bg-white p-6 text-sm text-gray-500">{filtered ? '沒有符合的文章。' : <>庫裡還沒有文章。<Link href="/dashboard/import" className="underline">匯入一個 .md 檔</Link>就會出現在這裡。</>}</section>
      ) : (
        <div className="lib-sheet">
          <table aria-label="內容庫">
            <thead><tr>
              <th scope="col"><input type="checkbox" aria-label="選這一頁" checked={pagePicked} onChange={e => toggle(rows.map(r => r.id), e.target.checked)} /></th>
              <th scope="col">正文</th><th scope="col">狀態</th><th scope="col">主題</th><th scope="col">策略</th><th scope="col">系列</th><th scope="col">來源</th><th scope="col">帳號</th>
            </tr></thead>
            <tbody>
              {rows.map(r => (
                <Fragment key={r.id}>
                  <tr className={picked.has(r.id) ? 'is-picked' : ''}>
                    <td><input type="checkbox" aria-label={`選 ${r.code || r.id}`} checked={picked.has(r.id)} onChange={e => toggle([r.id], e.target.checked)} /></td>
                    <td className="lib-text">
                      <button type="button" aria-expanded={openId === r.id} onClick={() => setOpenId(openId === r.id ? null : r.id)}>{r.text.replace(/\n\s*\n/g, '\n')}</button>
                      <span className="lib-muted">{r.code}{r.media.length > 0 && <><ImageIcon className="h-3 w-3" aria-label="有圖" />{r.media.length}</>}
                        {r.replies.length > 0 && <span>＋{r.replies.length} 則留言</span>}
                        {r.origin === 'ai' && <span className="lib-ai">AI{r.angle && ` · ${r.angle}`}</span>}
                        {r.checks && <span className={`lib-score ${passed(r.checks) === 12 ? 'is-good' : ''}`} title="品質檢查，點正文看每一項">檢查 {passed(r.checks)}/12</span>}</span>
                      {r.similar && <span className="lib-warn">很像：{r.similar.label}（{Math.round(r.similar.score * 100)}%）</span>}
                    </td>
                    <td><StateCell row={r} busy={busy} onSet={status => void patch([r.id], { status })} /></td>
                    <td><select value={r.topic} aria-label="主題" disabled={busy} onChange={e => void patch([r.id], { topic: e.target.value })}><option value="">—</option>{names('topic').map(t => <option key={t.id}>{t.name}</option>)}</select></td>
                    <td className="lib-tags">{r.strategies.map(s => <span key={s}>{s}</span>)}</td>
                    <td>{r.series}{r.series_number !== null && <span className="lib-muted"> #{String(r.series_number).padStart(3, '0')}</span>}</td>
                    <td><SourceCell row={r} /></td>
                    <td className="lib-who">{r.username ? `@${r.username}` : '—'}{r.platform === 'instagram' && <span className="lib-muted"> IG</span>}</td>
                  </tr>
                  {openId === r.id && (
                    <tr className="lib-open"><td colSpan={8}><ItemEditor row={r} terms={terms} accounts={usable} onSave={p => patch([r.id], p)} onClose={() => setOpenId(null)} /></td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="lib-pager">
          <button type="button" disabled={page === 0} onClick={() => { setPage(page - 1); setOpenId(null); }}>上一頁</button>
          <span>{page + 1} / {pages}</span>
          <button type="button" disabled={page >= pages - 1} onClick={() => { setPage(page + 1); setOpenId(null); }}>下一頁</button>
        </div>
      )}
    </div>
  );
}

function StateCell({ row, busy, onSet }: { row: LibraryRow; busy: boolean; onSet: (status: string) => void }) {
  if (inLibrary(row.state) || row.state === 'pulled') {
    const why = row.problem || (row.state === 'ready' ? notNow({ contentType: row.content_type, verifiedAt: row.verified_at, expiresAt: row.expires_at }, new Date().getTime()) : '')
      || (row.stuck_behind !== null ? `同系列 #${String(row.stuck_behind).padStart(3, '0')} 暫停中，等它先發` : '');
    return (
      <>
        <select value={row.state} aria-label="狀態" data-state={row.state} disabled={busy} onChange={e => onSet(e.target.value)}>
          {row.state === 'pulled' && <option value="pulled" disabled>已撤下</option>}
          <option value="ready">可發</option><option value="hold">暫停</option>
        </select>
        {why && <span className="lib-warn">{why}</span>}
      </>
    );
  }
  const at = row.posted_at ?? row.scheduled_at;
  return (
    <>
      <span className="lib-state" data-state={row.state}>{row.url ? <a href={row.url} target="_blank" rel="noopener noreferrer">已發</a> : STATE_NAME[row.state]}</span>
      {at && <span className="lib-muted">{shortTime(at)}</span>}
      {row.views !== null && <span className="lib-muted">{row.views} 次瀏覽 · {row.likes} 讚</span>}
      {row.error && <span className="lib-warn">{row.error}</span>}
    </>
  );
}

function SourceCell({ row }: { row: LibraryRow }) {
  const link = /^https?:\/\/\S+$/.test(row.source) ? row.source : '';
  const short = row.source.replace(/^https?:\/\/(www\.)?/, '');
  return (
    <>
      {link ? <a className="lib-source" href={link} target="_blank" rel="noopener noreferrer">{short}</a> : <span className="lib-source">{short}</span>}
      {(row.content_type === 'timely' || row.verified_at) && <span className="lib-muted">{row.verified_at ? `${row.verified_at.slice(5)} 查證` : '時效，未查證'}</span>}
    </>
  );
}
