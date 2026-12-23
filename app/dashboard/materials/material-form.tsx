'use client';

import { useState } from 'react';
import type { Material } from '@/lib/materials';
import { call, today, type Term } from '../library/client';
import { MATERIAL_KINDS as KIND_NAME } from '@/lib/material-kinds';

/** Add a material, or change one (then its posts still in the library follow a new 查證 date). */
export function MaterialForm({ material, terms, onDone, onCancel }: {
  material: Material | null; terms: Term[]; onDone: (message: string) => void; onCancel: () => void;
}) {
  const [kind, setKind] = useState(material?.kind ?? 'github');
  const [title, setTitle] = useState(material?.title ?? '');
  const [url, setUrl] = useState(material?.url ?? '');
  const [notes, setNotes] = useState(material?.notes ?? '');
  const [topic, setTopic] = useState(material?.topic ?? '');
  const [timely, setTimely] = useState(material?.content_type === 'timely');
  const [verified, setVerified] = useState(material?.verified_at ?? '');
  const [expires, setExpires] = useState(material?.expires_at ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setBusy(true); setError('');
    const fields = { kind, title, url, notes, topic, contentType: timely ? 'timely' : 'evergreen', verifiedAt: verified, expiresAt: expires };
    const r = material ? await call('PATCH', '/api/library/materials', { id: material.id, patch: fields }) : await call('POST', '/api/library/materials', fields);
    setBusy(false);
    if (r.error) { setError(r.error); return; }
    onDone(material ? `存好了${r.posts ? `，${r.posts} 篇還在庫裡的文章跟著換了查證日期` : ''}` : `加進素材庫：${title}`);
  };

  return (
    <div className="mat-form">
      <label>類型<select value={kind} onChange={e => setKind(e.target.value as typeof kind)}>
        {Object.entries(KIND_NAME).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></label>
      <label className="is-wide">名字<input type="text" value={title} placeholder="例如 Embla Carousel、《為你自己學 Git》" onChange={e => setTitle(e.target.value)} /></label>
      <label className="is-wide">網址<input type="url" value={url} placeholder="https://" onChange={e => setUrl(e.target.value)} /></label>
      <label className="is-full">筆記
        <textarea value={notes} rows={6} placeholder="AI 只會用這裡寫到的事實：重點、數字、你的看法、跟別的東西比的差異。個人經歷寫越具體越好。" onChange={e => setNotes(e.target.value)} />
      </label>
      <label>主題<select value={topic} onChange={e => setTopic(e.target.value)}><option value="">（沒有）</option>
        {terms.filter(t => t.kind === 'topic').map(t => <option key={t.id}>{t.name}</option>)}</select></label>
      <label>常青或時效<select value={timely ? 'timely' : 'evergreen'} onChange={e => setTimely(e.target.value === 'timely')}>
        <option value="evergreen">常青：什麼時候發都對</option><option value="timely">時效：發之前要查證</option></select></label>
      <label>查證日期<span className="lib-edit__day"><input type="date" value={verified} onChange={e => setVerified(e.target.value)} /><button type="button" onClick={() => setVerified(today())}>今天</button></span></label>
      <label>到期日<input type="date" value={expires} onChange={e => setExpires(e.target.value)} /></label>
      {error && <p role="alert" className="is-full text-sm text-red-700">{error}</p>}
      <div className="lib-edit__actions is-full">
        <button type="button" onClick={onCancel}>取消</button>
        <button type="button" className="bg-black" disabled={busy || !title.trim()} onClick={() => void save()}>{busy ? '等一下…' : material ? '存' : '加進素材庫'}</button>
      </div>
    </div>
  );
}
