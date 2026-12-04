'use client';

import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { WhenPicker, toLocalInput } from './when-picker';

export type Platform = 'threads' | 'instagram';
export interface AccountOption { id: number; username: string; platform: Platform }

// Mirrors PLATFORM_LIMITS on the server; the server re-checks.
const LIMITS: Record<Platform, { label: string; maxText: number; maxImages: number; needsImage: boolean }> = {
  threads: { label: 'Threads', maxText: 500, maxImages: 20, needsImage: false },
  instagram: { label: 'IG', maxText: 2200, maxImages: 10, needsImage: true },
};
const DEFAULT_LEAD_MIN = 5;

export function ComposeForm({ accounts, pickedAt, onDone }: {
  accounts: AccountOption[];
  /** Set from the calendar: switches to scheduling at that time. */
  pickedAt: { at: number; nonce: number } | null;
  onDone: (message: string) => void;
}) {
  const [selected, setSelected] = useState<number[]>(accounts.length === 1 ? [accounts[0].id] : []);
  const [text, setText] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(0);
  const [scheduled, setScheduled] = useState(false);
  const [when, setWhen] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLElement>(null);
  const length = [...text].length;
  const chosen = accounts.filter(a => selected.includes(a.id)).map(a => LIMITS[a.platform]);
  const active = chosen.length ? chosen : [LIMITS.threads];
  const MAX = Math.min(...active.map(l => l.maxText));
  const MAX_IMAGES = Math.min(...active.map(l => l.maxImages));
  const needsImage = chosen.some(l => l.needsImage) && images.length === 0;

  // A calendar click arrives as a new nonce: adopt it during render, then scroll once it is on screen.
  const [seenNonce, setSeenNonce] = useState<number | null>(null);
  if (pickedAt && pickedAt.nonce !== seenNonce) {
    setSeenNonce(pickedAt.nonce);
    setScheduled(true);
    setWhen(toLocalInput(pickedAt.at));
  }
  useEffect(() => {
    if (seenNonce !== null) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [seenNonce]);

  const toggle = (id: number) => setSelected(current => current.includes(id) ? current.filter(v => v !== id) : [...current, id]);

  const upload = async (files: File[]) => {
    const room = MAX_IMAGES - images.length;
    if (files.length > room) setError(`一篇最多 ${MAX_IMAGES} 張圖`);
    for (const file of files.slice(0, Math.max(room, 0))) {
      setUploading(n => n + 1);
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/media', { method: 'POST', body: form }).catch(() => null);
      const data = res ? await res.json().catch(() => ({})) : {};
      setUploading(n => n - 1);
      if (!res?.ok || !data.name) { setError(data.error || '圖片上傳失敗'); continue; }
      setImages(current => [...current, data.name as string]);
    }
  };

  const onPaste = (event: React.ClipboardEvent) => {
    const files = [...event.clipboardData.files].filter(file => file.type.startsWith('image/'));
    if (files.length) { event.preventDefault(); void upload(files); }
  };

  const setMode = (next: boolean) => {
    setScheduled(next);
    if (next && !when) setWhen(toLocalInput(Date.now() + DEFAULT_LEAD_MIN * 60_000));
  };

  const submit = async () => {
    setError('');
    const scheduledAt = scheduled && when ? new Date(when).getTime() : null;
    setBusy(true);
    const res = await fetch('/api/compose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountIds: selected, text, media: images, scheduledAt }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data.error || '送出失敗'); return; }
    const failed = (data.posts || []).filter((p: { status: string }) => p.status === 'failed' || p.status === 'unknown');
    if (failed.length) { setError(failed[0].error || '發文失敗'); onDone(''); return; }
    setText('');
    setImages([]);
    setScheduled(false);
    setWhen('');
    onDone(scheduledAt ? '已排程' : '已發出');
  };

  const hasContent = text.trim().length > 0 || images.length > 0;
  const canSubmit = selected.length > 0 && hasContent && !needsImage && images.length <= MAX_IMAGES && length <= MAX && !busy && uploading === 0 && (!scheduled || Boolean(when));

  return (
    <section ref={formRef} className="bg-white p-5">
      {(['threads', 'instagram'] as Platform[]).map(platform => {
        const group = accounts.filter(a => a.platform === platform);
        if (!group.length) return null;
        return (
          <div key={platform} className="compose-accounts">
            <span className="compose-accounts__label">{LIMITS[platform].label}</span>
            {group.map(account => (
              <button key={account.id} type="button" onClick={() => toggle(account.id)} aria-pressed={selected.includes(account.id)}
                className={`compose-chip ${selected.includes(account.id) ? 'compose-chip--on' : ''}`}>@{account.username}</button>
            ))}
          </div>
        );
      })}
      <textarea value={text} onChange={e => setText(e.target.value)} onPaste={onPaste} placeholder="想說什麼？（可以直接貼上圖片）" rows={6} className="mt-4 w-full" aria-label="貼文內容" />

      {(images.length > 0 || uploading > 0) && (
        <div className="compose-images mt-3">
          {images.map(name => (
            <div key={name} className="compose-thumb">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/media/${name}`} alt="" />
              <button type="button" aria-label="移除這張圖" onClick={() => setImages(current => current.filter(n => n !== name))}><X className="h-3 w-3" /></button>
            </div>
          ))}
          {uploading > 0 && <div className="compose-thumb compose-thumb--loading"><Loader2 className="h-4 w-4 animate-spin" /></div>}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => fileInput.current?.click()} disabled={images.length >= MAX_IMAGES} className="flex items-center gap-1.5 px-3 py-1.5 text-sm">
          <ImagePlus className="h-4 w-4" />圖片{images.length > 0 && ` ${images.length}/${MAX_IMAGES}`}
        </button>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png" multiple hidden onChange={e => { void upload([...(e.target.files || [])]); e.target.value = ''; }} />
        <span className={`text-xs ${length > MAX ? 'text-red-700' : 'text-gray-500'}`}>{length} / {MAX}</span>
        {needsImage && <span className="text-xs text-red-700">IG 一定要有圖</span>}
        {images.length > MAX_IMAGES && <span className="text-xs text-red-700">IG 一篇最多 {MAX_IMAGES} 張</span>}
      </div>

      <div className="compose-when mt-4">
        <div className="compose-segment" role="group" aria-label="發文時間">
          <button type="button" aria-pressed={!scheduled} onClick={() => setMode(false)} className={!scheduled ? 'is-on' : ''}>立即發</button>
          <button type="button" aria-pressed={scheduled} onClick={() => setMode(true)} className={scheduled ? 'is-on' : ''}>排程</button>
        </div>
        {scheduled && <WhenPicker value={when} onChange={setWhen} defaultLeadMin={DEFAULT_LEAD_MIN} />}
      </div>

      <div className="mt-4 flex justify-end">
        <button type="button" disabled={!canSubmit} onClick={() => void submit()} className="flex items-center gap-2 bg-black px-5 py-2 text-sm">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}{scheduled ? '排程' : '立即發出'}
        </button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}
