'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { isMeta, useDashboard } from '../dashboard-context';
import { ChannelAvatar } from '../channel-avatar';
import { askConfirm } from '../confirm-dialog';
import { RuleEditor, type Rule } from './rule-editor';

// Auto-reply: a short list of rules written as sentences, plus what was answered lately.
interface LogEntry { id: number; username: string; commenter: string; comment_text: string; status: string; error: string | null; created_at: number }

const formatTime = (ms: number) => new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
const LOG_STATUS: Record<string, string> = { sent: '已回', partial: '部分成功', failed: '失敗', pending: '處理中' };
const quote = (s: string) => `「${s.length > 40 ? `${s.slice(0, 40)}…` : s}」`;

export default function AutoReplyPage() {
  const { accounts } = useDashboard();
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [editing, setEditing] = useState<Rule | 'new' | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/auto-reply');
    if (!res.ok) return;
    const data = await res.json();
    setRules([...(data.rules || [])]);
    setLog([...(data.log || [])]);
  }, []);

  useEffect(() => {
    const first = setTimeout(() => { void load(); }, 0);
    const timer = setInterval(() => { void load(); }, 30_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [load]);

  const toggle = async (rule: Rule) => {
    const res = await fetch('/api/auto-reply', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: rule.id, accountId: rule.account_id, enabled: !rule.enabled, keywords: rule.keywords, replies: rule.replies, dmText: rule.dm_text, oncePerUser: rule.once_per_user }),
    });
    setError(res.ok ? '' : (await res.json().catch(() => ({}))).error || '改不了');
    void load();
  };

  const remove = async (rule: Rule) => {
    if (!await askConfirm('這篇之後的留言就不會自動回了。', { title: '刪掉這條自動回覆？', ok: '刪除', danger: true })) return;
    await fetch(`/api/auto-reply?id=${rule.id}`, { method: 'DELETE' });
    void load();
  };

  if (accounts === null || rules === null) return <div className="p-6 text-gray-500">載入中…</div>;
  if (accounts.length === 0) return <div className="p-6"><h1>自動回覆</h1><p className="text-sm">先<Link href="/dashboard/credentials" className="text-blue-600">連一個帳號</Link>。</p></div>;
  const avatarOf = (id: number) => accounts.find(a => a.id === id)?.avatar_url;

  return (
    <div className="p-6">
      <div className="posts-head">
        <h1 className="posts-head__title">自動回覆</h1>
        <div className="posts-head__right">
          {editing === null && <button type="button" className="flex items-center gap-1.5 bg-black px-4 py-2 text-sm" onClick={() => setEditing('new')}><Plus className="h-4 w-4" />新增自動回覆</button>}
        </div>
      </div>
      <p className="ar-hint mb-4">有人在你貼文底下留言，幾分鐘內自動回他。只回開啟之後的新留言。第一次用：到<Link href="/dashboard/credentials" className="text-blue-600">帳號頁</Link>把要用的帳號各按一次「重新授權」。</p>
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}

      {editing === 'new' && <RuleEditor accounts={accounts.filter(a => isMeta(a.platform))} rule={null} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />}

      {rules.length === 0 && editing === null && <section className="bg-white p-6 text-sm text-gray-500">還沒有自動回覆。按右上「新增自動回覆」。</section>}
      <div className="ar-list">
        {rules.map(rule => editing !== 'new' && editing?.id === rule.id ? (
          <RuleEditor key={rule.id} accounts={accounts} rule={rule} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />
        ) : (
          <section key={rule.id} className={`ar-rule ${rule.enabled ? '' : 'is-off'}`}>
            <ChannelAvatar username={rule.username} platform={rule.platform} size={40} src={avatarOf(rule.account_id)} />
            <div className="ar-rule__body">
              <p className="ar-rule__when"><b>@{rule.username}</b> 有人留言{rule.keywords.length ? <>含 {rule.keywords.map(k => <span key={k} className="ar-chip ar-chip--static">{k}</span>)}</> : '（每則）'}</p>
              {rule.post_id && <p className="ar-rule__post">只限這篇：{(rule.post_text || '').split(/\r?\n/).find(l => l.trim())?.slice(0, 40) || '（貼文已刪）'}</p>}
              {rule.replies.length > 0 && <p className="ar-rule__then">公開回 {quote(rule.replies[0])}{rule.replies.length > 1 && <span className="text-gray-400"> 等 {rule.replies.length} 種說法</span>}</p>}
              {rule.dm_text && <p className="ar-rule__then">私訊 {quote(rule.dm_text)}</p>}
              <p className="ar-hint">{rule.once_per_user ? '同一個人只回一次' : '每則都回'}</p>
              {rule.last_error && <p className="text-xs text-red-700">{rule.last_error}</p>}
            </div>
            <div className="ar-rule__side">
              <button type="button" role="switch" aria-checked={rule.enabled} className={`ar-switch ${rule.enabled ? 'is-on' : ''}`} onClick={() => void toggle(rule)} title={rule.enabled ? '關掉' : '打開'}><span /></button>
              <button type="button" className="post-link text-xs" onClick={() => setEditing(rule)}>編輯</button>
              <button type="button" className="post-link text-xs" onClick={() => void remove(rule)}>刪除</button>
            </div>
          </section>
        ))}
      </div>

      {log.length > 0 && (
        <>
          <h2 className="mb-3 mt-8">最近回過</h2>
          <div className="bg-white">
            {log.map(entry => (
              <div key={entry.id} className="post-row text-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                  <span>@{entry.username}</span><span>·</span><span>{formatTime(entry.created_at)}</span>
                  <span className={`ml-auto px-2 py-0.5 ${entry.status === 'sent' ? 'bg-green-100' : entry.status === 'failed' ? 'bg-red-100' : 'bg-gray-100'}`}>{LOG_STATUS[entry.status] || entry.status}</span>
                </div>
                <p className="mt-1"><b>{entry.commenter}</b>：{entry.comment_text}</p>
                {entry.error && <p className="mt-1 text-xs text-red-700">{entry.error}</p>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
