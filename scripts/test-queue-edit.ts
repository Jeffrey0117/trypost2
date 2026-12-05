// Editing a queued post on a throwaway database: words only → keeps its place; new time → leaves the queue
// and the ones behind it move up. Run: npm run test:queue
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
  db.close();
  console.log('ok queue edit');
}
main()
  .catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; })
  .finally(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* db still open after a failure */ } });
