import { getDb } from './db';

// The emoji row under the composer: the owner's most-used emoji, learned from what they wrote.
// No settings — write differently and the row follows. New users get a small starter set.

export const STARTER_EMOJIS = ['😂', '🤣', '🥹', '🙏', '🔥', '✨'] as const;
export const EMOJI_ROW_SIZE = 6;
/** Always at the front of the row, whatever was written (Jeff 2026-12-09: 😭 and 🔗). */
export const PINNED_EMOJIS = ['😭', '🔗'] as const;
/** Never offered, even when used a lot (Jeff 2026-12-09: no 🌍, no 📍). */
const HIDDEN_EMOJIS = new Set(['🌍', '📍']);
const RECENT_POSTS = 150;
const NOT_EMOJI = new Set(['©', '®', '™', '‼', '⁉', '↔', '↕', '✓', '✔']);

const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Every emoji in a text, whole (skin tones, ZWJ families and ❤️ stay one piece). */
export function emojisIn(text: string): string[] {
  const out: string[] = [];
  for (const { segment } of segmenter.segment(text)) {
    if (!PICTOGRAPHIC.test(segment)) continue;
    const bare = segment.replace(/️/g, '');
    if (NOT_EMOJI.has(bare)) continue;
    out.push(segment);
  }
  return out;
}

/**
 * Ranks emoji by how many posts use them (a post full of 🔥🔥🔥 counts once), newest posts
 * first breaking ties, then tops the row up with starters the owner has not used.
 */
export function rankEmojis(texts: readonly string[], size = EMOJI_ROW_SIZE): string[] {
  const counts = new Map<string, { posts: number; firstSeen: number }>();
  texts.forEach((text, order) => {
    for (const emoji of new Set(emojisIn(text))) {
      const seen = counts.get(emoji);
      counts.set(emoji, seen ? { ...seen, posts: seen.posts + 1 } : { posts: 1, firstSeen: order });
    }
  });
  const pinned: string[] = [...PINNED_EMOJIS];
  const allowed = (e: string) => !pinned.includes(e) && !HIDDEN_EMOJIS.has(e.replace(/️/g, ''));
  const learned = [...counts.entries()]
    .sort((a, b) => b[1].posts - a[1].posts || a[1].firstSeen - b[1].firstSeen)
    .map(([emoji]) => emoji)
    .filter(allowed);
  const starters = STARTER_EMOJIS.filter(e => allowed(e) && !learned.includes(e));
  return [...pinned, ...learned, ...starters].slice(0, size);
}

/** The owner's row, from their latest posts on every account (newest first). */
export function ownerEmojis(ownerId: string): string[] {
  const rows = getDb().prepare(`
    SELECT p.text FROM scheduled_posts p JOIN threads_accounts a ON a.id = p.account_id
    WHERE a.owner_id = ? AND p.status <> 'cancelled'
    ORDER BY p.created_at DESC LIMIT ?
  `).all(ownerId, RECENT_POSTS) as { text: string }[];
  return rankEmojis(rows.map(r => r.text));
}
