'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Clock, ImagePlus, Loader2, MessageSquareReply, MessagesSquare, Volume2, VolumeX, X } from 'lucide-react';
import { keySound, keySoundLabel } from './key-sound';
import { useDashboard, PLATFORM_NAME, type Account, type ComposerRequest, type Platform } from './dashboard-context';
import { ChannelAvatar } from './channel-avatar';
import { MediaThumb, isVideo } from './media-thumb';
import { ThreadReplies, threadProblem } from './thread-replies';
import { PostPreview } from './post-preview';
import { WhenPicker, toLocalInput } from './when-picker';
import { uploadWithProgress } from './upload';
import { askConfirm } from './confirm-dialog';
import { EmojiRow } from './emoji-row';

// TryPost's composer: full screen, channels on top, editor on the left, live preview on the right.
// Mirrors PLATFORM_LIMITS on the server; the server re-checks.
const LIMITS: Record<Platform, { maxText: number; maxImages: number; needsImage: boolean }> = {
  threads: { maxText: 500, maxImages: 20, needsImage: false },
  instagram: { maxText: 2200, maxImages: 10, needsImage: true },
  youtube: { maxText: 5000, maxImages: 2, needsImage: false },
  dcard: { maxText: 10_000, maxImages: 20, needsImage: false },
};
const SHORT_NAME: Record<Platform, string> = { threads: 'Threads', instagram: 'IG', youtube: 'YT', dcard: 'Dcard' };
const DEFAULT_LEAD_MIN = 5;

interface Upload { id: number; pct: number; video: boolean }

/** Accounts with the same username on Threads and IG are one brand. Order kept as given. */
function brandsOf(accounts: Account[]): Account[][] {
  const groups = new Map<string, Account[]>();
  for (const a of accounts) {
    const key = a.username.toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), a].sort((x, y) => (x.platform === 'threads' ? 0 : 1) - (y.platform === 'threads' ? 0 : 1)));
  }
  return [...groups.values()];
}

export function ComposerDialog() {
  const { composer, accounts } = useDashboard();
  if (!composer || !accounts) return null;
  return <Composer key={composer.nonce} request={composer} accounts={accounts} />;
}

function Composer({ request, accounts }: { request: ComposerRequest; accounts: Account[] }) {
  const { closeComposer, reload, setNotice, setSendJob } = useDashboard();
  // 修改: the same window, filled with the post; its account is fixed and the time is always shown.
  const edit = request.edit;
  // 再排一篇: starts filled from another post; otherwise a normal new post.
  const from = edit ?? request.copyFrom;
  const [selected, setSelected] = useState<number[]>(request.accountIds.length ? request.accountIds : accounts.length === 1 ? [accounts[0].id] : []);
  const [text, setText] = useState(from?.text ?? '');
  const [images, setImages] = useState<string[]>(from?.media ?? []);
  const [pending, setPending] = useState<Upload[]>([]);
  const uploading = pending.length;
  // 加入排程 = into the account's queue (next free daily slot). A fixed time only when you ask for one
  // (or opened the composer from a calendar day).
  const [scheduled, setScheduled] = useState(request.at !== null);
  const [when, setWhen] = useState(request.at !== null ? toLocalInput(request.at) : '');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [story, setStory] = useState(from?.kind === 'story');
  // 串文: own follow-up comments under the post (Threads accounts only)
  // Dcard only
  const [title, setTitle] = useState(from?.title ?? '');
  const [board, setBoard] = useState(from?.board ?? '');
  const [thread, setThread] = useState<string[]>(from?.replies ?? []);
  // how many went into the queue from this window, and where the last one landed
  const [queued, setQueued] = useState(0);
  const [lastQueued, setLastQueued] = useState('');
  // 這篇的自動回覆 (optional): keywords empty = every comment
  const [arOn, setArOn] = useState(false);
  const [arKeywords, setArKeywords] = useState('');
  // Up to three ways to say the public reply; each comment gets one at random (looks less like a bot).
  const [arReplies, setArReplies] = useState<string[]>(['', '', '']);
  const arReply = arReplies.map(r => r.trim()).filter(Boolean)[0] ?? '';
  const [arDm, setArDm] = useState('');
  const [error, setError] = useState('');
  // 機械鍵盤聲: phone writing screen only
  const sound = useSyncExternalStore(keySound.onChange, () => keySound.sound, () => keySound.sound);
  const fileInput = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLDivElement>(null);

  // Emoji from the toolbar row go where the cursor is, and the cursor lands right after them.
  const insertAtCursor = (piece: string) => {
    const el = editor.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    setText(text.slice(0, start) + piece + text.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + piece.length, start + piece.length);
    });
  };

  const chosen = accounts.filter(a => selected.includes(a.id));
  // From the phone picker: one account, no channel strip; 換帳號 goes back to the picker.
  // On a phone every new post to one account gets this screen, whichever 發布 button opened it.
  const [onPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches);
  const [startedWithOne] = useState(() => !edit && selected.length === 1);
  const quickAccount = (request.quick || (onPhone && startedWithOne)) && !edit && chosen.length === 1 ? chosen[0] : null;
  const writingScreen = quickAccount !== null;
  useEffect(() => (writingScreen && editor.current ? keySound.attach(editor.current) : undefined), [writingScreen]);
  const limits = (chosen.length ? chosen : [{ platform: 'threads' as Platform }]).map(a => LIMITS[a.platform]);
  const maxText = Math.min(...limits.map(l => l.maxText));
  const maxImages = Math.min(...limits.map(l => l.maxImages));
  const needsImage = chosen.some(a => LIMITS[a.platform].needsImage) && images.length === 0;
  const hasInstagram = chosen.some(a => a.platform === 'instagram');
  const asStory = story && hasInstagram;
  const length = [...text].length;
  const changed = edit ? text !== edit.text || images.join() !== edit.media.join() || thread.join('\n') !== (edit.replies ?? []).join('\n') || title !== (edit.title ?? '') || board !== (edit.board ?? '') || when !== toLocalInput(edit.scheduled_at) : false;
  const copied = request.copyFrom ? text !== request.copyFrom.text || images.join() !== request.copyFrom.media.join() || title !== (request.copyFrom.title ?? '') || board !== (request.copyFrom.board ?? '') : true;
  const hasContent = text.trim().length > 0 || images.length > 0;
  // the board alone does not count: it stays filled in for the next post
  const dirty = edit ? changed : copied && (hasContent || title.trim().length > 0);
  const hasVideo = images.some(isVideo);
  // A video can take ONE extra image: it becomes the Reel's cover on IG.
  const hasCover = hasVideo && images.some(n => !isVideo(n));
  const canAddMore = hasVideo ? !hasCover : images.length < maxImages;

  const close = useCallback(async () => {
    if (!dirty || await askConfirm(edit ? '改的內容會不見。' : '寫的內容會不見。', { title: edit ? '改的還沒存，確定關掉？' : '還沒送出，確定關掉？', ok: '關掉', danger: true })) closeComposer();
  }, [dirty, edit, closeComposer]);

  useEffect(() => {
    editor.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);
  // Phone: the window is exactly the part of the screen the keyboard leaves free,
  // so the toolbar and the 發佈 buttons never hide behind the keyboard (every composer, not only quick mode).
  useEffect(() => {
    const vv = window.visualViewport;
    const el = root.current;
    if (!vv || !el) return;
    // quick screen up to 767px; the normal window is full screen only up to 700px (above that it is a centred box)
    const phone = { get matches() { return window.matchMedia(el.classList.contains('is-quick') ? '(max-width: 767px)' : '(max-width: 700px)').matches; } };
    const fit = () => {
      // Turned sideways past phone width: hand the position back to the CSS window.
      el.style.top = phone.matches ? `${vv.offsetTop}px` : '';
      el.style.height = phone.matches ? `${vv.height}px` : '';
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); el.style.top = ''; el.style.height = ''; };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  // One click on a brand's avatar picks all of its networks (Threads + IG of the same name); click again to drop them.
  const toggleBrand = (brand: Account[]) => {
    // YouTube only takes a video, so the avatar leaves it out until there is one.
    // Dcard wants a title and a board of its own: only when it is the one you clicked, or by its own box.
    const ids = brand.filter(a => (a.platform !== 'youtube' || hasVideo) && (a.platform !== 'dcard' || brand.length === 1)).map(a => a.id);
    setSelected(current => ids.some(id => current.includes(id)) ? current.filter(id => !ids.includes(id)) : [...current, ...ids]);
  };
  const toggle = (id: number) => setSelected(current => current.includes(id) ? current.filter(v => v !== id) : [...current, id]);

  const upload = async (files: File[]) => {
    // A post is images, or one video plus at most one image (its cover).
    const videos = files.filter(f => f.type.startsWith('video/'));
    const stills = files.length - videos.length;
    const imagesNow = images.filter(n => !isVideo(n)).length;
    if (videos.length > 1 || (videos.length && hasVideo)) { setError('一篇只能有一支影片'); return; }
    if (videos.length || hasVideo) {
      if (imagesNow + stills > 1) { setError('影片旁邊只能再放一張圖，那張會當 IG 封面'); return; }
    }
    const room = hasVideo || videos.length ? 2 - images.length : maxImages - images.length;
    if (files.length > room) setError(`一篇最多 ${maxImages} 張圖`);
    for (const file of files.slice(0, Math.max(room, 0))) {
      const id = Date.now() + Math.random();
      const video = file.type.startsWith('video/');
      setPending(list => [...list, { id, pct: 0, video }]);
      const { ok, data } = await uploadWithProgress(file, pct => setPending(list => list.map(u => u.id === id ? { ...u, pct } : u)));
      setPending(list => list.filter(u => u.id !== id));
      if (!ok || !data.name) { setError(data.error || '上傳失敗'); continue; }
      setImages(current => [...current, data.name as string]);
    }
  };

  // 12-05 拖檔進來 (整個視窗都接)
  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const files = [...event.dataTransfer.files].filter(f => f.type.startsWith('image/') || f.type.startsWith('video/'));
    if (files.length) void upload(files);
  };
  // dragover keeps firing while a file hovers over the window; once it stops (dragged back out, or dropped elsewhere)
  // the "放開就加進來" layer goes away. dragleave alone misses leaving through a child element.
  const dragTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDragOver = (event: React.DragEvent) => {
    if (![...event.dataTransfer.types].includes('Files')) return;
    event.preventDefault();
    setDragging(true);
    if (dragTimer.current) clearTimeout(dragTimer.current);
    dragTimer.current = setTimeout(() => setDragging(false), 200);
  };

  const onPaste = (event: React.ClipboardEvent) => {
    const files = [...event.clipboardData.files].filter(file => file.type.startsWith('image/'));
    if (files.length) { event.preventDefault(); void upload(files); }
  };

  const setMode = (next: boolean) => {
    setScheduled(next);
    if (next && !when) setWhen(toLocalInput(Date.now() + DEFAULT_LEAD_MIN * 60_000));
  };

  const submit = async (mode: 'now' | 'later') => {
    setError('');
    const scheduledAt = mode === 'now' ? null : scheduled && when ? new Date(when).getTime() : 'queue';
    setBusy(true);
    const res = await fetch('/api/compose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountIds: selected, text, media: images, scheduledAt, story: asStory,
      thread: hasThreads ? thread : [], title, board,
      autoReply: arOn ? { keywords: arKeywords.split(/[,，、\s]+/).map(k => k.trim()).filter(Boolean), replies: arReplies.map(r => r.trim()).filter(Boolean), dm: arDm } : undefined }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data.error || '送出失敗'); return; }
    void reload();
    const made = (data.posts || []) as { id: number; scheduled_at: number }[];
    const firstAt = made[0]?.scheduled_at;
    const at = (ms: number) => new Date(ms).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
    if (scheduledAt === 'queue') {
      // 狂塞模式: stay open with the same accounts, clear the content, say where it went.
      setQueued(q => q + 1);
      setLastQueued(firstAt ? at(firstAt) : '');
      setText(''); setTitle(''); setImages([]); setStory(false); setThread([]);
      setArOn(false); setArKeywords(''); setArReplies(['', '', '']); setArDm('');
      editor.current?.focus();
      return;
    }
    const dcardIds = new Set([...made].sort((a, b) => a.id - b.id).filter((_, i) => accounts.find(a => a.id === selected[i])?.platform === 'dcard').map(p => p.id));
    setNotice(scheduledAt === null ? (dcardIds.size ? 'Dcard 那篇在等瀏覽器，打開登入那個帳號的 Dcard 就能接著發' : '') : firstAt ? `已排進 ${at(firstAt)}` : '已排程');
    if (scheduledAt === null) {
      const ids = made.map(p => p.id).filter(id => !dcardIds.has(id));
      if (ids.length) setSendJob({ ids, kind: hasVideo ? 'video' : images.length ? 'image' : 'text', startedAt: Date.now() });
    }
    closeComposer();
  };

  // 修改: save (or 現在發) the post in place. Same time = it keeps its place in the queue.
  const saveEdit = async (now: boolean) => {
    if (!edit) return;
    const at = new Date(when).getTime();
    if (!now && !Number.isFinite(at)) return;
    setError('');
    setBusy(true);
    const res = await fetch('/api/compose', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: edit.id, text, media: images, scheduledAt: now ? null : at, thread: hasThreads ? thread : undefined, ...(hasDcard ? { title, board } : {}) }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data.error || '存不了'); return; }
    void reload();
    if (now && !hasDcard) setSendJob({ ids: [edit.id], kind: hasVideo ? 'video' : images.length ? 'image' : 'text', startedAt: Date.now() });
    closeComposer();
  };

  const hasThreads = chosen.some(a => a.platform === 'threads');
  const hasDcard = chosen.some(a => a.platform === 'dcard');
  const dcardProblem = !hasDcard ? '' : hasVideo ? 'Dcard 只能放圖片，不能放影片' : !title.trim() ? 'Dcard 要填標題' : !board.trim() ? 'Dcard 要填看板' : '';
  const needsVideo = chosen.some(a => a.platform === 'youtube') && !hasVideo;
  const arProblem = !arOn || (hasDcard && chosen.length === 1) ? '' : !arReply.trim() && !(hasInstagram && arDm.trim()) ? '自動回覆要填回覆內容' : hasThreads && !arReply.trim() ? 'Threads 只能公開回覆，要填「回覆」' : '';
  const storyProblem = asStory && images.length !== 1 ? '限時動態只能放一張圖或一支影片' : dcardProblem || arProblem || (hasThreads ? threadProblem(thread) : '');
  const canSubmit = selected.length > 0 && hasContent && !needsImage && !needsVideo && !storyProblem && images.length <= Math.max(maxImages, 2) && length <= maxText && !busy && uploading === 0;
  const problem = selected.length === 0 ? '先在上面選要發到哪些帳號' : needsImage ? 'Instagram 一定要有圖或影片' : needsVideo ? 'YouTube 只能發影片' : storyProblem || (images.length > maxImages && !hasVideo ? `最多 ${maxImages} 張圖` : length > maxText ? `超過 ${maxText} 字` : '');

  return (
    <>
    <div className="composer-backdrop" onClick={close} aria-hidden="true" />
    <div ref={root} className={`composer brutal-main${dragging ? ' is-dragging' : ''}${quickAccount ? ' is-quick' : ''}`} role="dialog" aria-modal="true" aria-label={edit ? '修改貼文' : '發布貼文'}
      onDragOver={onDragOver} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }} onDrop={onDrop}>
      {dragging && <div className="composer-drop">放開就加進來（圖片或影片）</div>}
      {quickAccount ? (
      <header className="composer__head composer__qhead">
        <button type="button" className="composer__close" aria-label="關閉" onClick={close}><X className="h-5 w-5" /></button>
        <button type="button" className="composer__qwho" onClick={close} title="換帳號">
          <ChannelAvatar username={quickAccount.username} platform={quickAccount.platform} size={28} src={quickAccount.avatar_url} />
          <span>@{quickAccount.username}</span><ChevronDown className="h-4 w-4" />
        </button>
        <button type="button" disabled={!canSubmit || (scheduled && !when)} onClick={() => void submit('later')} className="composer__qbtn composer__queue"
          title={scheduled ? '排在下面選的時間' : '排進這個帳號的下一個時段'}>排程</button>
        <button type="button" disabled={!canSubmit} onClick={() => void submit('now')} className="composer__qbtn bg-black">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : '發佈'}
        </button>
      </header>
      ) : (
      <header className="composer__head">
        <h2>{edit ? '修改貼文' : request.copyFrom?.id ? '再排一篇' : '發布貼文'}</h2>
        <button type="button" className="composer__close" aria-label="關閉" onClick={close}><X className="h-4 w-4" /></button>
      </header>
      )}

      <div className="composer__body">
        <section className="composer__edit">
          {quickAccount ? null : (
          <div className="composer__channels" aria-label="發到哪些帳號">
            {brandsOf(edit ? accounts.filter(a => a.id === edit.account_id) : accounts).map(brand => {
              const on = brand.filter(a => selected.includes(a.id));
              return (
                <div key={brand[0].username.toLowerCase()} className={`composer-brand ${on.length ? 'is-on' : ''}`}>
                  <button type="button" className="composer-brand__avatar" disabled={!!edit} onClick={() => toggleBrand(brand)} aria-pressed={on.length > 0}
                    title={brand.length > 1 ? `@${brand[0].username}：Threads 和 IG 一起選` : `${PLATFORM_NAME[brand[0].platform]} @${brand[0].username}`}>
                    <ChannelAvatar username={brand[0].username} platform={brand[0].platform} size={36} src={brand[0].avatar_url} />
                  </button>
                  <div className="composer-brand__nets">
                    {brand.map(a => (
                      <label key={a.id} className="composer-net" title={`發到 ${PLATFORM_NAME[a.platform]} @${a.username}`}>
                        <input type="checkbox" checked={selected.includes(a.id)} disabled={!!edit} onChange={() => toggle(a.id)} />
                        {SHORT_NAME[a.platform]}
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
            <span className="composer__channels-hint">{edit ? '修改這篇排程，帳號不能換' : chosen.length ? brandsOf(chosen).map(b => `@${b[0].username}（${b.map(a => SHORT_NAME[a.platform]).join(' + ')}）`).join('、') : '點頭像選帳號，同名的 Threads 和 IG 會一起選'}</span>
          </div>
          )}

          {queued > 0 && (
            <p className="composer__queued">✓ 已排隊 {queued} 篇{lastQueued && `，最後一篇預計 ${lastQueued} 發`}。繼續寫下一篇，或關掉視窗。時間跟著帳號的發文時段走，改時段會自動重排。</p>
          )}
          <div className="composer__card">
            {hasDcard && (
              <div className="composer__dcard">
                <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Dcard 標題" aria-label="Dcard 標題" maxLength={80} />
                <input value={board} onChange={e => setBoard(e.target.value)} placeholder="看板，例如：心情" aria-label="Dcard 看板" maxLength={40} />
              </div>
            )}
            <textarea ref={editor} value={text} onChange={e => setText(e.target.value)} onPaste={onPaste}
              placeholder={quickAccount ? '想說什麼？' : '想說什麼？（圖片、影片可以直接貼上或拖進來）'} aria-label="貼文內容" className="composer__text" />
            {(images.length > 0 || uploading > 0) && (
              <div className="compose-images px-3 pb-3">
                {images.map(name => (
                  <div key={name} className="compose-thumb">
                    <MediaThumb name={name} />
                    {hasVideo && !isVideo(name) && <em className="compose-thumb__tag">封面</em>}
                    <button type="button" aria-label="移除" onClick={() => setImages(current => current.filter(n => n !== name))}><X className="h-3 w-3" /></button>
                  </div>
                ))}
                {pending.map(u => (
                  <div key={u.id} className="compose-thumb compose-thumb--loading">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{u.pct < 100 ? `上傳 ${u.pct}%` : u.video ? '轉檔中…' : '處理中…'}</span>
                    {u.pct < 100 && <i style={{ width: `${u.pct}%` }} />}
                  </div>
                ))}
              </div>
            )}
            <div className="composer__toolbar">
              <button type="button" onClick={() => fileInput.current?.click()} disabled={!canAddMore} className="flex items-center gap-1.5 px-3 py-1.5 text-sm">
                <ImagePlus className="h-4 w-4" />{hasVideo ? (hasCover ? '圖片 / 影片' : '加封面圖') : quickAccount ? (quickAccount.platform === 'youtube' ? '影片' : '圖片') : '圖片 / 影片'}{images.length > 0 && !hasVideo && ` ${images.length}/${maxImages}`}
              </button>
              {quickAccount && (
                <button type="button" onClick={() => setMode(!scheduled)} className={`composer__qtime${scheduled ? ' is-on' : ''}`} aria-pressed={scheduled}>
                  <Clock className="h-4 w-4" />{scheduled ? '已指定時間' : '時間'}
                </button>
              )}
              {quickAccount && hasThreads && thread.length === 0 && (
                <button type="button" onClick={() => setThread([''])} className="composer__qtime"><MessagesSquare className="h-4 w-4" />接留言</button>
              )}
              {quickAccount && !hasDcard && (
                <button type="button" onClick={() => setArOn(!arOn)} className={`composer__qtime${arOn ? ' is-on' : ''}`} aria-pressed={arOn}><MessageSquareReply className="h-4 w-4" />自動回覆</button>
              )}
              {hasInstagram && !edit && (
                <label className="composer__story" title="IG 帳號發成限時動態；Threads 照常發">
                  <input type="checkbox" checked={story} onChange={e => setStory(e.target.checked)} />{quickAccount ? '限時動態' : 'IG 發成限時動態'}
                </label>
              )}
              {quickAccount && (
                <button type="button" onClick={() => keySound.next()} className={`composer__qtime${sound !== 'off' ? ' is-on' : ''}`} aria-label={`鍵盤聲：${sound === 'off' ? '關' : keySoundLabel(sound)}，按一下換`} title="打字的鍵盤聲，按一下換：茶軸、紅軸、青軸、關">
                  {sound !== 'off' ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}{keySoundLabel(sound)}
                </button>
              )}
              <EmojiRow onPick={insertAtCursor} />
              <input ref={fileInput} type="file" accept="image/jpeg,image/png,video/mp4,video/quicktime" multiple hidden onChange={e => { void upload([...(e.target.files || [])]); e.target.value = ''; }} />
              <span className={`ml-auto text-xs ${length > maxText ? 'text-red-700' : 'text-gray-500'}`}>{length} / {maxText}</span>
            </div>
          </div>

          {/* phone quick mode: everything under the text sits in one small box of its own, so the screen itself never scrolls */}
          <div className="composer__after">
          {hasThreads && (!quickAccount || thread.length > 0) && <ThreadReplies replies={thread} onChange={setThread} />}
          {hasThreads && hasInstagram && thread.some(t => t.trim()) && <p className="text-xs text-gray-500">接的留言只發在 Threads，IG 只發主文。</p>}

          {!edit && (!quickAccount || arOn) && !(hasDcard && chosen.length === 1) && <div className={`composer__ar ${arOn ? 'is-on' : ''}`}>
            <label className="composer__ar-toggle">
              <input type="checkbox" checked={arOn} onChange={e => setArOn(e.target.checked)} />
              這篇有人留言就自動回覆<small>（選填）</small>
            </label>
            {arOn && (
              <div className="composer__ar-body">
                <input value={arKeywords} onChange={e => setArKeywords(e.target.value)} placeholder="關鍵字，例如：+1、想要（空白 = 每則留言都回）" aria-label="關鍵字" />
                <div className="composer__ar-replies">
                  {arReplies.map((r, i) => (
                    <input key={i} value={r} onChange={e => setArReplies(arReplies.map((v, j) => j === i ? e.target.value : v))}
                      placeholder={['公開回覆，例如：私訊你了！', '第二種說法（選填），例如：已私訊～', '第三種說法（選填），例如：傳給你囉'][i]} aria-label={`公開回覆 ${i + 1}`} />
                  ))}
                </div>
                {hasInstagram && <input value={arDm} onChange={e => setArDm(e.target.value)} placeholder="IG 私訊（選填），例如：資料在這 https://…" aria-label="IG 私訊" />}
                <small>每則留言從上面幾句隨機挑一句回。同一個人只回一次。可以到「自動回覆」頁改或關掉。</small>
              </div>
            )}
          </div>}

          {asStory && <p className="composer__warn">IG 限時動態<b>只發圖</b>，上面寫的字不會出現（IG 不支援）。圖不是直式的話，會放在中間、背景用同一張圖模糊墊滿，右邊預覽就是發出去的樣子。Threads 帳號照常發成貼文。</p>}
          {hasVideo && hasInstagram && !hasCover && !asStory && <p className="text-xs text-gray-500">想換 IG 封面就再放一張圖，那張會當封面（Threads 不用封面）。</p>}
          {scheduled && <WhenPicker value={when} onChange={setWhen} defaultLeadMin={DEFAULT_LEAD_MIN} resetValue={edit ? toLocalInput(edit.scheduled_at) : undefined} />}
          {edit?.queued && when !== toLocalInput(edit.scheduled_at) ? <p className="text-xs text-gray-500">改了時間就固定在這個時間，不跟著排隊。</p> : null}
          {(error || problem) && <p role="alert" className={`text-sm ${error ? 'text-red-700' : 'text-gray-500'}`}>{error || problem}</p>}
          </div>
        </section>

        <aside className="composer__preview" aria-label="預覽">
          <PostPreview accounts={chosen} text={text} images={images} thread={thread} story={asStory} title={title} board={board} />
        </aside>
      </div>
      <footer className="composer__foot">
        {edit ? (
        <div className="composer__actions">
          <button type="button" className="composer__time-link" onClick={close}>取消</button>
          <button type="button" disabled={!canSubmit} onClick={() => { void askConfirm('不等排程時間，馬上發出去。', { title: '現在就發這篇？', ok: '現在發' }).then(yes => { if (yes) void saveEdit(true); }); }} className="composer__queue px-4 py-2 text-sm">現在發</button>
          <button type="button" disabled={!canSubmit || !when} onClick={() => void saveEdit(false)} className="flex items-center gap-2 bg-black px-5 py-2 text-sm">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}儲存
          </button>
        </div>
        ) : (
        <div className="composer__actions">
          <button type="button" className="composer__time-link" onClick={() => setMode(!scheduled)}>{scheduled ? '不指定時間' : '指定時間'}</button>
          <button type="button" disabled={!canSubmit || (scheduled && !when)} onClick={() => void submit('later')} className="composer__queue px-4 py-2 text-sm"
            title={scheduled ? '排在下面選的時間' : '排進每個帳號自己設的下一個時段（排在已經排好的後面；時段在帳號頁設）'}>
            {scheduled ? '排在這個時間' : '加入排程'}
          </button>
          <button type="button" disabled={!canSubmit} onClick={() => void submit('now')} className="flex items-center gap-2 bg-black px-5 py-2 text-sm">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}立即發出
          </button>
        </div>
        )}
      </footer>
    </div>
    </>
  );
}
