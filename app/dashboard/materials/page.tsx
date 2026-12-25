'use client';

import Link from 'next/link';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import type { Material } from '@/lib/materials';
import { MATERIAL_KINDS } from '@/lib/material-kinds';
import { notNow } from '@/lib/library-pick';
import { isMeta, useDashboard } from '../dashboard-context';
import { askConfirm } from '../confirm-dialog';
import { call, today, type Term } from '../library/client';
import { MaterialForm } from './material-form';
import { WritePanel } from './write-panel';

// 研究素材庫: what posts are written from. One material → a few posts from different angles (AI 寫文), each one
// checked; a 時效 material is checked here, and its posts in the library follow.
type Filter = Record<'q' | 'kind' | 'type', string>;
const EMPTY: Filter = { q: '', kind: '', type: '' };
type Open = { id: number; what: 'edit' | 'write' } | null;

export default function MaterialsPage() {
  const { accounts } = useDashboard();
  const usable = (accounts ?? []).filter(a => isMeta(a.platform));
  const [filter, setFilter] = useState<Filter>(EMPTY);
  const [list, setList] = useState<Material[] | null>(null);
  const [terms, setTerms] = useState<Term[]>([]);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const [note, setNote] = useState('');
  const latest = useRef(0);

  const load = useCallback(async () => {
    const turn = ++latest.current;
    const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => v).map(([k, v]) => (k === 'type' && v === 'todo' ? ['check', 'todo'] : [k, v])));
    const r = await call('GET', `/api/library/materials?${q}`);
    if (turn !== latest.current) return;
    if (r.error) { setNote(r.error); return; }
    setList(r.materials as Material[]);
    setTerms(r.terms as Term[]);
  }, [filter]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, filter.q ? 250 : 0); return () => clearTimeout(t); }, [load, filter.q]);

  // while something is being written, look again every few seconds
  const writing = list?.some(m => m.ai_status === 'writing');
  useEffect(() => {
    if (!writing) return;
    const t = setInterval(() => { void load(); }, 4000);
    return () => clearInterval(t);
  }, [writing, load]);

  const done = async (message: string) => { setNote(message); setAdding(false); setOpen(null); await load(); };
  const verify = async (m: Material) => {
    const r = await call('PATCH', '/api/library/materials', { id: m.id, patch: { verifiedAt: today() } });
    await done(r.error || `「${m.title}」今天查證過${r.posts ? `，${r.posts} 篇還在庫裡的文章跟著更新` : ''}`);
  };
  const remove = async (m: Material) => {
    if (!await askConfirm(m.posts ? `從它寫的 ${m.posts} 篇文章會留在內容庫。` : '素材的筆記會一起刪掉。', { title: `刪掉「${m.title}」？`, ok: '刪掉', danger: true })) return;
    const r = await call('DELETE', '/api/library/materials', { id: m.id });
    await done(r.error || `刪掉「${m.title}」`);
  };

  if (!list) return <div className="p-6 text-gray-500">{note || '載入中…'}</div>;
  const filtered = Object.values(filter).some(Boolean);

  return (
    <div className="p-6">
      <div className="posts-head">
        <h1 className="posts-head__title">素材庫</h1>
        <div className="posts-head__right">
          <Link href="/dashboard/library?origin=ai" className="lib-tool">AI 寫的文章</Link>
          <button type="button" className="lib-tool lib-tool--main" aria-expanded={adding} onClick={() => { setAdding(!adding); setOpen(null); }}><Plus className="h-4 w-4" />加素材</button>
        </div>
      </div>
      <p className="ar-hint mb-3">先把研究過的東西記在這裡（專案、套件、書、案例、自己的經歷），再從一筆素材寫出幾篇角度不同的文章。AI 只用筆記裡寫到的事實。</p>
      {adding && <section className="mat-panel"><MaterialForm material={null} terms={terms} onDone={m => void done(m)} onCancel={() => setAdding(false)} /></section>}

      <div className="lib-filters">
        <input type="search" value={filter.q} placeholder="找名字、筆記、網址" aria-label="搜尋" onChange={e => setFilter({ ...filter, q: e.target.value })} />
        <select value={filter.kind} aria-label="類型" onChange={e => setFilter({ ...filter, kind: e.target.value })}>
          <option value="">類型</option>{Object.entries(MATERIAL_KINDS).map(([k, name]) => <option key={k} value={k}>{name}</option>)}
        </select>
        <select value={filter.type} aria-label="常青或時效" onChange={e => setFilter({ ...filter, type: e.target.value })}>
          <option value="">常青／時效</option><option value="evergreen">常青</option><option value="timely">時效</option><option value="todo">時效，還沒查證</option>
        </select>
        {filtered && <button type="button" className="lib-link" onClick={() => setFilter(EMPTY)}>清掉篩選</button>}
      </div>
      <p role="status" className="matrix-note">{note}</p>

      {list.length === 0 ? (
        <section className="bg-white p-6 text-sm text-gray-500">{filtered ? '沒有符合的素材。' : '素材庫還是空的。按「加素材」記下第一個研究過的東西。'}</section>
      ) : (
        <div className="lib-sheet">
          <table aria-label="素材庫" className="mat-table">
            <thead><tr><th scope="col">素材</th><th scope="col">類型</th><th scope="col">查證</th><th scope="col">文章</th><th scope="col">動作</th></tr></thead>
            <tbody>
              {list.map(m => (
                <Fragment key={m.id}>
                  <tr>
                    <td className="mat-title">
                      <b>{m.title}</b>
                      {m.url && <a className="lib-source" href={m.url} target="_blank" rel="noopener noreferrer">{m.url.replace(/^https?:\/\/(www\.)?/, '')}</a>}
                      {m.notes && <span className="mat-notes">{m.notes}</span>}
                      {m.ai_status && <span className={m.ai_status === 'error' ? 'lib-warn' : 'lib-muted'}>{m.ai_status === 'writing' ? '✍ ' : ''}{m.ai_note}</span>}
                    </td>
                    <td>{MATERIAL_KINDS[m.kind]}{m.topic && <span className="lib-muted">{m.topic}</span>}</td>
                    <td><CheckCell m={m} onVerify={() => void verify(m)} /></td>
                    <td>{m.posts ? <Link className="lib-source" href={`/dashboard/library?material=${m.id}`}>{m.posts} 篇{m.posted ? `（${m.posted} 篇進佇列）` : ''}</Link> : <span className="lib-muted">還沒寫</span>}</td>
                    <td className="mat-actions">
                      <button type="button" className="lib-tool" disabled={m.ai_status === 'writing' || !usable.length} aria-expanded={open?.id === m.id && open.what === 'write'}
                        onClick={() => setOpen(open?.id === m.id && open.what === 'write' ? null : { id: m.id, what: 'write' })}><Sparkles className="h-4 w-4" />寫文</button>
                      <button type="button" className="lib-link" onClick={() => setOpen(open?.id === m.id && open.what === 'edit' ? null : { id: m.id, what: 'edit' })}>編輯</button>
                      <button type="button" className="lib-link lib-danger" onClick={() => void remove(m)}>刪掉</button>
                    </td>
                  </tr>
                  {open?.id === m.id && (
                    <tr className="lib-open"><td colSpan={5}>
                      {open.what === 'edit'
                        ? <MaterialForm material={m} terms={terms} onDone={msg => void done(msg)} onCancel={() => setOpen(null)} />
                        : <WritePanel material={m} terms={terms} accounts={usable} onStarted={msg => void done(msg)} onCancel={() => setOpen(null)} />}
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CheckCell({ m, onVerify }: { m: Material; onVerify: () => void }) {
  const why = notNow({ contentType: m.content_type, verifiedAt: m.verified_at, expiresAt: m.expires_at }, new Date().getTime());
  if (m.content_type !== 'timely' && !m.verified_at && !m.expires_at) return <span className="lib-muted">常青</span>;
  return (
    <>
      <span className="lib-muted">{m.content_type === 'timely' ? '時效' : '常青'}{m.verified_at && ` · ${m.verified_at} 查證`}{m.expires_at && ` · 到 ${m.expires_at}`}</span>
      {why && <span className="lib-warn">{why}</span>}
      {m.verified_at !== today() && <button type="button" className="lib-link" onClick={onVerify}>今天查證過</button>}
    </>
  );
}
