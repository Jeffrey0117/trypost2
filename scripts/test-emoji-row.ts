// The composer's emoji row: learned from the owner's own posts, others' posts never leak in.
// Run: npm run test:emoji
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-emoji-'));
process.env.THREADS_DATA_DIR = root;

async function main() {
  const { emojisIn, rankEmojis, ownerEmojis, STARTER_EMOJIS, PINNED_EMOJIS, EMOJI_ROW_SIZE } = await import('../lib/emoji-usage');
  const P = [...PINNED_EMOJIS];

  assert.deepEqual(emojisIn('笑死🤣 ❤️ 👍🏽 👨‍👩‍👧 abc 123 ©'), ['🤣', '❤️', '👍🏽', '👨‍👩‍👧'], 'whole emoji, no digits or ©');
  assert.deepEqual(rankEmojis([]), [...P, ...STARTER_EMOJIS].slice(0, EMOJI_ROW_SIZE), 'nothing written yet: pinned, then starters');
  assert.deepEqual(rankEmojis(['🔥🔥🔥🔥', '🥲 好', '🥲 再一次'], 5), [...P, '🥲', '🔥', '😂'], 'pinned first, then counted per post, topped up with starters');
  assert.deepEqual(rankEmojis(['🌍 📍 🌍', '🌍 走', '😭 🔗'], 4), [...P, '😂', '🤣'], 'hidden never shown, pinned not repeated');
  assert.deepEqual(rankEmojis(['👀', '🫠']).slice(2, 4), ['👀', '🫠'], 'tie: newest post first');
  assert.equal(new Set(rankEmojis(['😂🤣🙏'])).size, EMOJI_ROW_SIZE, 'starters never repeat what was learned');

  const { initDB, getDb } = await import('../lib/db');
  initDB();
  const db = getDb();
  const now = Date.now();
  const addAccount = db.prepare("INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, created_at, updated_at) VALUES (?, 'threads', ?, ?, 'x', ?, ?)");
  const me = Number(addAccount.run('me', '1', 'me', now, now).lastInsertRowid);
  const other = Number(addAccount.run('other', '2', 'other', now, now).lastInsertRowid);
  const addPost = db.prepare("INSERT INTO scheduled_posts (account_id, text, scheduled_at, status, created_at) VALUES (?, ?, ?, ?, ?)");
  addPost.run(me, '出門 🐸', now, 'posted', now);
  addPost.run(me, '又是 🐸', now, 'scheduled', now + 1);
  addPost.run(me, '取消的 🦄🦄', now, 'cancelled', now + 2);
  addPost.run(other, '別人的 🍕', now, 'posted', now + 3);

  const row = ownerEmojis('me');
  assert.equal(row[P.length], '🐸', 'my most-used right after the pinned');
  assert.ok(!row.includes('🍕'), "someone else's posts stay out");
  assert.ok(!row.includes('🦄'), 'cancelled posts do not count');
  db.close();
  console.log('emoji row: ok');
}

main()
  .catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; })
  .finally(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* db still open after a failure */ } });
