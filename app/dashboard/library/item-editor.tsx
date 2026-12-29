'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Palette, X } from 'lucide-react';
import { CHECKS, passed } from '@/lib/library-checks';
import { linksToReply } from '@/lib/post-replies';
import type { Account } from '../dashboard-context';
import { PLATFORM_NAME } from '../dashboard-context';
import { MediaThumb } from '../media-thumb';
import { ThreadReplies, threadProblem } from '../thread-replies';
import { uploadWithProgress } from '../upload';
import { inLibrary, today, type ItemPatch, type LibraryRow, type Term } from './client';
import { PictureMaker } from './picture-maker';

/** One post opened up under its row. In the queue already: only the tags can change here. */
export function ItemEditor({ row, terms, accounts, onSave, onClose }: {
  row: LibraryRow; terms: Term[]; accounts: Account[]; onSave: (patch: ItemPatch) => Promise<boolean>; onClose: () => void;
}) {
  const open = inLibrary(row.state);
  const [text, setText] = useState(row.text);
  const [media, setMedia] = useState(row.media);
  const [replies, setReplies] = useState(row.replies);
  const [accountId, setAccountId] = useState(row.account_id);
  const [topic, setTopic] = useState(row.topic);
  const [strategies, setStrategies] = useState(row.strategies);
  const [series, setSeries] = useState(row.series);
  const [number, setNumber] = useState(row.series_number === null ? '' : String(row.series_number));
  const [emotion, setEmotion] = useState(row.emotion);
  const [timely, setTimely] = useState(row.content_type === 'timely');
  const [source, setSource] = useState(row.source);
  const [verified, setVerified] = useState(row.verified_at);
  const [expires, setExpires] = useState(row.expires_at);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [drawing, setDrawing] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const names = (kind: Term['kind']) => terms.filter(t => t.kind === kind);
  const length = [...text.trim()].length;
  const instagram = accounts.find(a => a.id === accountId)?.platform === 'instagram';
  const max = instagram ? 2200 : 500;
  const moved = linksToReply(text, replies.map(r => r.trim()).filter(Boolean));

  const addImages = async (files: FileList | null) => {
    setBusy(true); setError('');
    for (const f of [...(files ?? [])]) {
      const { ok, data } = f.type.startsWith('image/') ? await uploadWithProgress(f, () => undefined) : { ok: false, data: { error: '只收圖片', name: undefined } };
      const name = data.name;
      if (ok && name) setMedia(prev => [...prev, name]);
      else setError(data.error || '上傳失敗');
    }
    setBusy(false);
    if (file.current) file.current.value = '';
  };

  const pickSeries = (name: string) => {
    setSeries(name);
    const next = terms.find(t => t.kind === 'series' && t.name === name)?.next_number;
    if (name !== row.series) setNumber(name ? String(next ?? 1) : '');
  };

  const save = async () => {
    const tooLong = threadProblem(replies);
    if (tooLong) { setError(tooLong); return; }
    setBusy(true); setError('');
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, n) => v === b[n]);
    const ok = await onSave({
      topic, strategies, series, seriesNumber: number === '' ? null : Number(number), emotion, contentType: timely ? 'timely' : 'evergreen', source, verifiedAt: verified, expiresAt: expires,
      ...(open && text !== row.text ? { text } : {}),
      ...(open && !same(media, row.media) ? { media } : {}),
      ...(open && !same(replies, row.replies) ? { replies } : {}),
      ...(open && accountId !== row.account_id ? { accountId } : {}),
    });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <div className="lib-edit">
      <div className="lib-edit__post">
        <textarea value={text} readOnly={!open} rows={Math.min(16, Math.max(6, text.split('\n').length + 1))} aria-label="正文" onChange={e => setText(e.target.value)} />
        <div className="lib-edit__under">
          <span className={length > max ? 'is-over' : ''}>{length} / {max}</span>
          {!open && <span>已經進佇列，要改字到「貼文紀錄」改，或先收回庫裡</span>}
          {open && !instagram && moved.text !== text && <button type="button" className="lib-link" onClick={() => { setText(moved.text); setReplies(moved.replies); }}>網址移到留言</button>}
        </div>
        {open && (!instagram || replies.length > 0) && <ThreadReplies replies={replies} onChange={setReplies} />}
        {!open && row.replies.length > 0 && <div className="thread-peek"><ol>{row.replies.map((r, n) => <li key={n}>{r}</li>)}</ol></div>}
        <div className="lib-edit__media">
          {media.map(name => (
            <span key={name}><MediaThumb name={name} />
              {open && <button type="button" aria-label="拿掉這張圖" onClick={() => setMedia(media.filter(m => m !== name))}><X className="h-3 w-3" /></button>}
            </span>
          ))}
          {open && <button type="button" className="lib-edit__add" disabled={busy} onClick={() => file.current?.click()}><ImagePlus className="h-4 w-4" />加圖</button>}
          {open && <button type="button" className="lib-edit__add" disabled={busy} aria-expanded={drawing} onClick={() => setDrawing(!drawing)}><Palette className="h-4 w-4" />做圖</button>}
          <input ref={file} type="file" accept="image/png,image/jpeg" multiple hidden onChange={e => void addImages(e.target.files)} />
        </div>
        {drawing && <PictureMaker text={text} sign={`@${accounts.find(a => a.id === accountId)?.username ?? ''}`.replace(/^@$/, '')} onAdd={name => setMedia(prev => [...prev, name])} onClose={() => setDrawing(false)} />}
        {row.checks && (
          <details className="lib-checks" open={passed(row.checks) < CHECKS.length}>
            <summary>品質檢查 {passed(row.checks)}/{CHECKS.length}{row.angle && ` · 角度：${row.angle}`}</summary>
            <ol>{row.checks.results.map((r, n) => <li key={n} className={r.ok ? 'is-ok' : 'is-bad'}><b>{r.ok ? '✓' : '✗'} {CHECKS[n]}</b>{r.note && <span>{r.note}</span>}</li>)}</ol>
          </details>
        )}
      </div>

      <div className="lib-edit__tags">
        <label>主題<select value={topic} onChange={e => setTopic(e.target.value)}><option value="">（沒有）</option>{names('topic').map(t => <option key={t.id}>{t.name}</option>)}</select></label>
        <label>帳號<select value={accountId ?? ''} disabled={!open} onChange={e => setAccountId(Number(e.target.value) || null)}>
          <option value="">選一個帳號</option>{accounts.map(a => <option key={a.id} value={a.id}>{PLATFORM_NAME[a.platform]} @{a.username}</option>)}</select></label>
        <label>系列<select value={series} onChange={e => pickSeries(e.target.value)}><option value="">（沒有）</option>{names('series').map(t => <option key={t.id}>{t.name}</option>)}</select></label>
        <label>編號<input type="number" min={0} value={number} disabled={!series} onChange={e => setNumber(e.target.value)} /></label>
        <label>類型<select value={timely ? 'timely' : 'evergreen'} onChange={e => setTimely(e.target.value === 'timely')}><option value="evergreen">常青</option><option value="timely">時效</option></select></label>
        <label>情緒<input type="text" value={emotion} onChange={e => setEmotion(e.target.value)} /></label>
        <label>查證日期<span className="lib-edit__day"><input type="date" value={verified} onChange={e => setVerified(e.target.value)} /><button type="button" onClick={() => setVerified(today())}>今天</button></span></label>
        <label>到期日<input type="date" value={expires} onChange={e => setExpires(e.target.value)} /></label>
        <label className="is-wide">來源<input type="text" value={source} placeholder="https://" onChange={e => setSource(e.target.value)} /></label>
        <fieldset className="is-wide"><legend>敘事策略</legend>
          {names('strategy').map(t => {
            const on = strategies.includes(t.name);
            return <button key={t.id} type="button" title={t.note} aria-pressed={on} className={`lib-chip ${on ? 'is-on' : ''}`} onClick={() => setStrategies(on ? strategies.filter(s => s !== t.name) : [...strategies, t.name])}>{t.name}</button>;
          })}
        </fieldset>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="lib-edit__actions">
        <button type="button" onClick={onClose}>取消</button>
        <button type="button" className="bg-black" disabled={busy || !text.trim()} onClick={() => void save()}>{busy ? '等一下…' : '存'}</button>
      </div>
    </div>
  );
}
