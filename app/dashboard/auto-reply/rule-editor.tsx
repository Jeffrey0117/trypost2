'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import type { Account } from '../dashboard-context';
import { ChannelAvatar } from '../channel-avatar';

// One rule, written as a sentence: on this account, when a comment (contains …), reply publicly (and DM on IG).
export interface Rule {
  id: number; account_id: number; username: string; platform: 'threads' | 'instagram'; enabled: boolean;
  keywords: string[]; replies: string[]; dm_text: string; once_per_user: boolean; last_error: string | null;
  /** Set = only this one post (made from the composer). */
  post_id?: number | null; post_text?: string | null;
}

const MAX_VARIANTS = 5;

export function RuleEditor({ accounts, rule, onSaved, onCancel }: { accounts: Account[]; rule: Rule | null; onSaved: () => void; onCancel: () => void }) {
  const [accountId, setAccountId] = useState<number | null>(rule?.account_id ?? accounts[0]?.id ?? null);
  const [everyComment, setEveryComment] = useState(rule ? rule.keywords.length === 0 : false);
  const [keywords, setKeywords] = useState<string[]>(rule?.keywords ?? []);
  const [draft, setDraft] = useState('');
  const [replies, setReplies] = useState<string[]>(rule?.replies.length ? rule.replies : ['']);
  const [dmText, setDmText] = useState(rule?.dm_text ?? '');
  const [oncePerUser, setOncePerUser] = useState(rule?.once_per_user ?? true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const account = accounts.find(a => a.id === accountId);
  const isIg = account?.platform === 'instagram';

  const addKeyword = () => {
    const words = draft.split(/[,，\n]/).map(w => w.trim()).filter(Boolean);
    if (words.length) setKeywords(prev => [...new Set([...prev, ...words])]);
    setDraft('');
  };

  const save = async () => {
    const pending = draft.trim() ? [...new Set([...keywords, draft.trim()])] : keywords;
    setSaving(true);
    setError('');
    const res = await fetch('/api/auto-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: rule?.id, accountId, enabled: rule ? rule.enabled : true, oncePerUser,
        keywords: everyComment ? [] : pending, replies: replies.filter(r => r.trim()), dmText: isIg ? dmText : '',
      }),
    });
    setSaving(false);
    if (res.ok) { onSaved(); return; }
    setError((await res.json().catch(() => ({}))).error || '存不了');
  };

  const needsKeyword = !everyComment && keywords.length === 0 && !draft.trim();

  return (
    <section className="ar-editor">
      <div className="ar-step">
        <p className="ar-step__label">哪個帳號</p>
        <div className="composer__channels">
          {accounts.map(a => (
            <button key={a.id} type="button" className={`composer-channel ${a.id === accountId ? 'is-on' : ''}`} onClick={() => setAccountId(a.id)} title={`@${a.username}`}>
              <ChannelAvatar username={a.username} platform={a.platform} size={36} src={a.avatar_url} />
            </button>
          ))}
        </div>
        {account && <p className="ar-hint">@{account.username} 最新 6 篇貼文底下的留言</p>}
      </div>

      <div className="ar-step">
        <p className="ar-step__label">什麼留言要回</p>
        <div className="compose-segment">
          <button type="button" className={!everyComment ? 'is-on' : ''} onClick={() => setEveryComment(false)}>有關鍵字才回</button>
          <button type="button" className={everyComment ? 'is-on' : ''} onClick={() => setEveryComment(true)}>每則都回</button>
        </div>
        {!everyComment && (
          <div className="ar-chips">
            {keywords.map(k => (
              <span key={k} className="ar-chip">{k}<button type="button" aria-label={`拿掉 ${k}`} onClick={() => setKeywords(prev => prev.filter(x => x !== k))}><X className="h-3 w-3" /></button></span>
            ))}
            <input value={draft} onChange={e => setDraft(e.target.value)} onBlur={addKeyword}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addKeyword(); } }}
              placeholder={keywords.length ? '再加…' : '例如 +1、連結（按 Enter 加）'} />
          </div>
        )}
        {!everyComment && <p className="ar-hint">中一個就算，不分大小寫</p>}
      </div>

      <div className="ar-step">
        <p className="ar-step__label">公開回覆{replies.length > 1 && <span>（隨機挑一種說法，比較不會被當洗版）</span>}</p>
        {replies.map((text, i) => (
          <div key={i} className="ar-variant">
            <textarea rows={2} value={text} onChange={e => setReplies(prev => prev.map((r, j) => j === i ? e.target.value : r))}
              placeholder={isIg && i === 0 ? '可以留空，只私訊' : '例如：私訊你囉！'} />
            {replies.length > 1 && <button type="button" aria-label="刪掉這種說法" onClick={() => setReplies(prev => prev.filter((_, j) => j !== i))}><X className="h-4 w-4" /></button>}
          </div>
        ))}
        {replies.length < MAX_VARIANTS && <button type="button" className="post-link text-xs" onClick={() => setReplies(prev => [...prev, ''])}>+ 再加一種說法</button>}
      </div>

      {isIg && (
        <div className="ar-step">
          <p className="ar-step__label">私訊他</p>
          <textarea rows={3} value={dmText} onChange={e => setDmText(e.target.value)} placeholder="可以留空。例如：連結在這 https://…" />
          <p className="ar-hint">IG 只准在留言後 7 天內私訊一次</p>
        </div>
      )}

      <label className="ar-check"><input type="checkbox" checked={oncePerUser} onChange={e => setOncePerUser(e.target.checked)} />同一個人只回一次</label>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="ar-editor__actions">
        <button type="button" className="post-link" onClick={onCancel}>取消</button>
        <button type="button" className="bg-black px-4 py-2 text-sm" disabled={saving || !accountId || needsKeyword} onClick={() => void save()}>{saving ? '儲存中…' : rule ? '儲存' : '開始自動回覆'}</button>
      </div>
    </section>
  );
}
