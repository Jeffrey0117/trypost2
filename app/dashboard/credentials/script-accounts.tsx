'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Plus } from 'lucide-react';
import { askConfirm } from '../confirm-dialog';

// 腳本發文 (Dcard): which browser profile holds which account, and the 連線碼 its userscript uses.
// A code is shown once, right after it is made; the server keeps only its hash.
interface Profile { id: number; name: string; connected: boolean; last_seen_at: number | null; accounts: { id: number; platform: string; username: string }[] }

const SCRIPT_URL = 'https://raw.githubusercontent.com/Jeffrey0117/tampermonkey-poopi-poster/main/poopi-poster.user.js';
const NEW = 'new';

const seen = (p: Profile) => !p.connected ? '連線碼已撤銷'
  : p.last_seen_at === null ? '腳本還沒連上來'
    : `腳本上次連線 ${new Date(p.last_seen_at).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}`;

export function ScriptAccounts({ accountCount, onChanged }: { accountCount: number; onChanged: () => void }) {
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [handle, setHandle] = useState('');
  const [target, setTarget] = useState(NEW);
  const [name, setName] = useState('');
  const [code, setCode] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/script/profiles');
    if (res.ok) setProfiles((await res.json()).profiles);
  }, []);
  // accountCount: an account removed in the list next door frees its profile. (Not a key: remounting would lose the code just shown.)
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load, accountCount]);

  const send = async (body: object): Promise<{ id: number; token?: string } | null> => {
    setError('');
    const res = await fetch('/api/script/profiles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) { setError(data.error || '沒有存成功，再試一次'); return null; }
    return data;
  };
  const showCode = (profile: string, token?: string) => { if (token) { setCode({ name: profile, token }); setCopied(false); } };

  const add = async () => {
    setBusy(true);
    let profileId = Number(target);
    if (target === NEW) {
      const made = await send({ action: 'create', name });
      if (!made) { setBusy(false); return; }
      profileId = made.id;
      showCode(name.trim(), made.token);
      setTarget(String(made.id)); // if the account name is refused, the next try reuses this profile
      setName('');
    }
    const added = await send({ action: 'account', platform: 'dcard', handle, profileId });
    if (added) { setHandle(''); setTarget(NEW); onChanged(); }
    await load();
    setBusy(false);
  };

  const renew = async (p: Profile) => {
    if (p.connected && !await askConfirm('舊的連線碼會馬上失效，要把新的貼進那個瀏覽器的腳本。', { title: `重新產生「${p.name}」的連線碼？`, ok: '重新產生' })) return;
    const made = await send({ action: 'renew', id: p.id });
    if (made) showCode(p.name, made.token);
    void load();
  };
  const revoke = async (p: Profile) => {
    if (!await askConfirm('那個瀏覽器的腳本會馬上領不到工作。之後可以再產生新的。', { title: `撤銷「${p.name}」的連線碼？`, ok: '撤銷', danger: true })) return;
    await send({ action: 'revoke', id: p.id });
    void load();
  };

  const copy = async () => {
    if (!code) return;
    try { await navigator.clipboard.writeText(code.token); setCopied(true); } catch { setError('複製不了，請自己選取連線碼'); }
  };

  const free = (profiles ?? []).filter(p => !p.accounts.some(a => a.platform === 'dcard'));
  const canAdd = !busy && handle.trim() !== '' && (target !== NEW || name.trim() !== '');

  return (
    <section className="account-steps">
      <h2>新增 Dcard 帳號</h2>
      <ol>
        <li>
          <span className="account-steps__n">1</span>
          <span className="account-steps__text">一個帳號用一個瀏覽器設定檔，先在裡面登入 Dcard<small>PooPi 不會問你密碼</small></span>
        </li>
        <li>
          <span className="account-steps__n">2</span>
          <span className="account-steps__text">在那個設定檔裝腳本<small>要先裝 Tampermonkey</small></span>
          <a href={SCRIPT_URL} target="_blank" rel="noopener noreferrer" className="invite-link">安裝腳本<ExternalLink className="h-3.5 w-3.5" /></a>
        </li>
        <li>
          <span className="account-steps__n">3</span>
          <span className="account-steps__text">填帳號，拿連線碼貼進腳本</span>
          <div className="script-form">
            <label>帳號<input value={handle} onChange={e => setHandle(e.target.value)} placeholder="個人頁網址 @ 後面那串" autoComplete="off" /></label>
            <label>設定檔
              <select value={target} onChange={e => setTarget(e.target.value)}>
                <option value={NEW}>新的設定檔</option>
                {free.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            {target === NEW && <label>設定檔名稱<input value={name} onChange={e => setName(e.target.value)} placeholder="例如：Chrome 主號" maxLength={40} autoComplete="off" /></label>}
            <button type="button" disabled={!canAdd} onClick={() => void add()} className="flex items-center gap-1.5 bg-black px-4 py-2 text-sm"><Plus className="h-4 w-4" />新增帳號</button>
          </div>
        </li>
      </ol>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {code && (
        <div className="script-code" role="status">
          <b>「{code.name}」的連線碼，只顯示這一次</b>
          <code>{code.token}</code>
          <button type="button" onClick={() => void copy()} className="account-row__btn">{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? '已複製' : '複製'}</button>
        </div>
      )}
      {(profiles?.length ?? 0) > 0 && (
        <ul className="script-profiles" aria-label="瀏覽器設定檔">
          {profiles!.map(p => (
            <li key={p.id}>
              <span><b>{p.name}</b><small>{p.accounts.length ? p.accounts.map(a => `@${a.username}`).join('、') : '還沒有帳號'}，{seen(p)}</small></span>
              <button type="button" className="account-row__btn" onClick={() => void renew(p)}>換連線碼</button>
              {p.connected && <button type="button" className="account-row__btn" onClick={() => void revoke(p)}>撤銷</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
