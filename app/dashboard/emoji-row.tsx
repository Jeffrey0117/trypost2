'use client';

import { useEffect, useState } from 'react';

// The owner's most-used emoji, quiet in the composer toolbar; a click drops one in at the cursor.
// The list is learned on the server from their own posts — nothing to set up.

let cached: string[] | null = null;

export function EmojiRow({ onPick }: { onPick: (emoji: string) => void }) {
  const [emojis, setEmojis] = useState<string[]>(cached ?? []);

  useEffect(() => {
    if (cached) return;
    let live = true;
    fetch('/api/compose/emojis')
      .then(res => (res.ok ? res.json() : null))
      .then((data: { emojis?: unknown } | null) => {
        const list = Array.isArray(data?.emojis) ? data.emojis.filter((e): e is string => typeof e === 'string') : [];
        cached = list;
        if (live) setEmojis(list);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);

  if (!emojis.length) return null;
  return (
    <div className="emoji-row" aria-label="常用表情">
      {emojis.map(emoji => (
        <button key={emoji} type="button" className="emoji-row__btn" title={`插入 ${emoji}`}
          onMouseDown={e => e.preventDefault()} onClick={() => onPick(emoji)}>{emoji}</button>
      ))}
    </div>
  );
}
