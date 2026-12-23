'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { call, type Term } from './client';

const KINDS: [Term['kind'], string][] = [['strategy', '策略'], ['topic', '主題'], ['series', '系列']];

/** 管理標籤: add, rename (changes every post), say what it is for, delete when unused. */
export function TermsPanel({ terms, onChanged }: { terms: Term[]; onChanged: (message: string) => void }) {
  const [kind, setKind] = useState<Term['kind']>('strategy');
  const [name, setName] = useState('');
  const label = KINDS.find(k => k[0] === kind)![1];
  const add = async () => {
    if (!name.trim()) return;
    const data = await call('POST', '/api/library/terms', { kind, name });
    if (!data.error) setName('');
    onChanged(data.error || `已新增${label}「${name.trim()}」`);
  };
  return (
    <div className="lib-terms">
      <div className="compose-segment" role="group" aria-label="哪一種標籤">
        {KINDS.map(([k, l]) => <button key={k} type="button" aria-pressed={kind === k} className={kind === k ? 'is-on' : ''} onClick={() => setKind(k)}>{l} {terms.filter(t => t.kind === k).length}</button>)}
      </div>
      <form className="lib-terms__add" onSubmit={e => { e.preventDefault(); void add(); }}>
        <input type="text" value={name} placeholder={`新${label}的名字`} aria-label={`新${label}的名字`} onChange={e => setName(e.target.value)} />
        <button type="submit" disabled={!name.trim()}><Plus className="h-4 w-4" />新增</button>
      </form>
      <ul>{terms.filter(t => t.kind === kind).map(t => <TermLine key={t.id} term={t} onChanged={onChanged} />)}</ul>
    </div>
  );
}

function TermLine({ term, onChanged }: { term: Term; onChanged: (message: string) => void }) {
  const [edit, setEdit] = useState<{ name: string; note: string } | null>(null);
  const save = async () => {
    const data = await call('PATCH', '/api/library/terms', { id: term.id, ...edit });
    if (!data.error) setEdit(null);
    onChanged(data.error || `已儲存「${edit?.name}」`);
  };
  const remove = async () => {
    const data = await call('DELETE', `/api/library/terms?id=${term.id}`);
    onChanged(data.error || `已刪除「${term.name}」`);
  };
  if (edit) {
    return (
      <li className="is-editing">
        <input type="text" value={edit.name} aria-label="名字" onChange={e => setEdit({ ...edit, name: e.target.value })} />
        <input type="text" value={edit.note} aria-label="寫作目的或說明" placeholder="寫作目的或說明" onChange={e => setEdit({ ...edit, note: e.target.value })} />
        <button type="button" className="lib-link" onClick={() => setEdit(null)}>取消</button>
        <button type="button" className="lib-link" disabled={!edit.name.trim()} onClick={() => void save()}>存</button>
      </li>
    );
  }
  return (
    <li>
      <b>{term.name}</b><span className="lib-muted">{term.note}</span>
      <span className="lib-muted">{term.used} 篇{term.next_number ? ` · 下一號 #${String(term.next_number).padStart(3, '0')}` : ''}</span>
      <button type="button" className="lib-link" onClick={() => setEdit({ name: term.name, note: term.note })}>改</button>
      {term.used === 0 && <button type="button" className="lib-link" onClick={() => void remove()}>刪</button>}
    </li>
  );
}
