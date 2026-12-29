'use client';

import { Plus, X } from 'lucide-react';
import { MAX_REPLY_CHARS, MAX_THREAD_REPLIES } from '@/lib/post-replies';

// 串文: the post's own follow-up comments, one box per comment, drawn as a chain under the post.
// Threads only — they go out right after the post, each under the one before.
export function ThreadReplies({ replies, onChange }: { replies: string[]; onChange: (next: string[]) => void }) {
  const set = (i: number, value: string) => onChange(replies.map((r, j) => (j === i ? value : r)));
  return (
    <div className="thread-replies">
      {replies.map((reply, i) => {
        const over = [...reply].length > MAX_REPLY_CHARS;
        return (
          <div key={i} className="thread-replies__item">
            <textarea value={reply} onChange={e => set(i, e.target.value)} rows={Math.min(8, Math.max(2, reply.split('\n').length + 1))}
              placeholder={i === 0 ? '接在貼文底下的第 1 則留言…' : `第 ${i + 1} 則，接在上一則底下…`} aria-label={`第 ${i + 1} 則留言`} autoFocus={reply === '' && i === replies.length - 1} />
            <div className="thread-replies__meta">
              <span className={over ? 'text-red-700' : ''}>{[...reply].length} / {MAX_REPLY_CHARS}</span>
              <button type="button" aria-label={`刪掉第 ${i + 1} 則留言`} onClick={() => onChange(replies.filter((_, j) => j !== i))}><X className="h-3 w-3" /></button>
            </div>
          </div>
        );
      })}
      {replies.length > 0 && <p className="text-xs text-gray-500">要遮住答案，前後加兩條直線：||答案||，點了才看得到。</p>}
      {replies.length < MAX_THREAD_REPLIES && (
        <button type="button" className="thread-replies__add" onClick={() => onChange([...replies, ''])}><Plus className="h-3.5 w-3.5" />接一則留言</button>
      )}
    </div>
  );
}

/** Any box over the limit → the message to show; blank boxes are simply dropped when sending. */
export const threadProblem = (replies: string[]) => {
  const i = replies.findIndex(r => [...r.trim()].length > MAX_REPLY_CHARS);
  return i >= 0 ? `第 ${i + 1} 則留言超過 ${MAX_REPLY_CHARS} 字` : '';
};
