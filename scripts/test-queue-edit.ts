// The queue on a throwaway database: editing (words only keeps its place, a new time leaves the line),
// 每隔 N 重排 and appending, quiet hours, removing from the middle. Run: npm run test:queue
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-queue-'));
process.env.THREADS_DATA_DIR = root;

async function main() {
  const { initDB, getDb } = await import('../lib/db');
  const { createScheduledPost, updateScheduledPost } = await import('../lib/manual-posts');
  const { nextQueueSlot } = await import('../lib/slots');
  initDB();
  const db = getDb();
  const now = Date.now();
  db.prepare("INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, created_at, updated_at, post_slots) VALUES ('me', 'threads', '1', 'a', 'x', ?, ?, '09:00')").run(now, now);
  const ids = [1, 2, 3].map(n => createScheduledPost('me', 1, `post ${n}`, nextQueueSlot(1), [], 'post', true));
  const row = (id: number) => db.prepare('SELECT text, scheduled_at, queued FROM scheduled_posts WHERE id = ?').get(id) as { text: string; scheduled_at: number; queued: number };
  const [t1, t2] = [row(ids[0]).scheduled_at, row(ids[1]).scheduled_at];

  assert.ok(updateScheduledPost('me', ids[0], 'post 1 fixed', t1));
  assert.deepEqual({ ...row(ids[0]) }, { text: 'post 1 fixed', scheduled_at: t1, queued: 1 }, 'words only: stays in the queue');

  const later = t1 + 30 * 86_400_000;
  assert.ok(updateScheduledPost('me', ids[0], 'post 1 fixed', later));
  assert.equal(row(ids[0]).queued, 0, 'new time: leaves the queue');
  assert.equal(row(ids[0]).scheduled_at, later);
  assert.equal(row(ids[1]).scheduled_at, t1, 'next one moves up into the freed slot');
  assert.equal(row(ids[2]).scheduled_at, t2);

  assert.equal(updateScheduledPost('someone else', ids[1], 'x', t1), false, 'not yours: refused');

  // 修改 in the composer can swap the pictures/video too; same time = keeps its place
  const pic = 'b'.repeat(32) + '.jpg';
  assert.ok(updateScheduledPost('me', ids[1], 'with a picture', t1, undefined, [pic]));
  assert.equal((db.prepare('SELECT media FROM scheduled_posts WHERE id = ?').get(ids[1]) as { media: string }).media, JSON.stringify([pic]));
  assert.equal(row(ids[1]).queued, 1, 'media-only edit stays in the queue');

  // a video plus one image (the IG Reels cover) is an allowed upload set
  const { validateOwnedMedia } = await import('../lib/media');
  const clip = 'c'.repeat(32) + '.mp4';
  for (const name of [pic, clip]) db.prepare('INSERT INTO media (name, owner_id, created_at) VALUES (?, ?, ?)').run(name, 'me', now);
  assert.deepEqual(validateOwnedMedia('me', [clip, pic]), [clip, pic], 'video + cover image accepted');
  assert.equal(validateOwnedMedia('someone else', [clip]), null, 'not yours: refused');

  // 每隔 3 小時重排 (quiet 01:00–08:00): the line is the order they were WRITTEN (ids[0] first, though it now sits a
  // month later), starting at the earliest time (t1 = 09:00); the account switches to 每隔 3 小時.
  const { respaceScheduledPosts } = await import('../lib/manual-posts');
  const H = 3600_000;
  assert.equal(respaceScheduledPosts('someone else', 1, 180, 60, 480), 0, 'not yours: nothing moves');
  assert.equal(respaceScheduledPosts('me', 1, 180, 60, 480), 3);
  assert.deepEqual([ids[0], ids[1], ids[2]].map(id => row(id).scheduled_at), [t1, t1 + 3 * H, t1 + 6 * H], 'written order, not time order');
  assert.ok([ids[0], ids[1], ids[2]].every(id => row(id).queued === 1), 'respaced posts follow the line');

  // 加入排程 now appends 3 h after the last one (18:00, 21:00, 00:00) and skips the quiet hours (03:00 → 08:00)
  const more = [4, 5, 6, 7].map(n => createScheduledPost('me', 1, 'post ' + n, nextQueueSlot(1), [], 'post', true));
  assert.deepEqual(more.map(id => row(id).scheduled_at), [t1 + 9 * H, t1 + 12 * H, t1 + 15 * H, t1 + 23 * H]);

  // remove the 15:00 one: everything behind moves up one step, still 3 h apart
  const { cancelScheduledPost } = await import('../lib/manual-posts');
  assert.ok(cancelScheduledPost('me', ids[2]));
  assert.deepEqual([ids[0], ids[1], ...more].map(id => row(id).scheduled_at), [t1, t1 + 3 * H, t1 + 6 * H, t1 + 9 * H, t1 + 12 * H, t1 + 15 * H]);

  // saving daily 發文時段 switches the account back
  const { setPostSlots } = await import('../lib/accounts');
  assert.ok(setPostSlots('me', 1, '09:00'));
  assert.equal((db.prepare('SELECT queue_gap FROM threads_accounts WHERE id = 1').get() as { queue_gap: number }).queue_gap, 0);

  // quiet hours, pure: 01:00–08:00 and a window across midnight (23:00–07:00)
  const { skipQuiet, isQuiet } = await import('../lib/slot-times');
  const at = (hh: number, mm = 0) => Date.UTC(2026, 11, 6, hh - 8, mm);
  assert.equal(skipQuiet(at(3, 20), 60, 480), at(8));
  assert.equal(skipQuiet(at(9), 60, 480), at(9));
  assert.equal(skipQuiet(at(23, 30), 1380, 420), at(31), '23:30 → next day 07:00');
  assert.equal(skipQuiet(at(6, 59), 1380, 420), at(7));
  assert.equal(isQuiet(at(3), 0, 0), false, 'start == end: never quiet');
  // 也發到 IG from a text-only Threads post: refused without a picture, goes with one added in the dialog
  const { crossPost } = await import('../lib/manual-posts');
  db.prepare("INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, created_at, updated_at) VALUES ('me', 'instagram', '2', 'a', 'x', ?, ?)").run(now, now);
  const textOnly = createScheduledPost('me', 1, 'words only', Date.now() + 86_400_000);
  assert.match((crossPost('me', textOnly) as { error: string }).error, /Instagram/);
  const made = crossPost('me', textOnly, [pic]);
  assert.ok(!('error' in made), 'with an added picture it goes');
  assert.equal((db.prepare('SELECT media FROM scheduled_posts WHERE id = ?').get((made as { id: number }).id) as { media: string }).media, JSON.stringify([pic]));
  const edited = crossPost('me', textOnly, [pic], 'words for IG');
  assert.equal((db.prepare('SELECT text FROM scheduled_posts WHERE id = ?').get((edited as { id: number }).id) as { text: string }).text, 'words for IG', 'IG copy takes the edited words');
  assert.equal((db.prepare('SELECT text FROM scheduled_posts WHERE id = ?').get(textOnly) as { text: string }).text, 'words only', 'original untouched');
  db.close();
  console.log('ok queue edit');
}
main()
  .catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; })
  .finally(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* db still open after a failure */ } });
