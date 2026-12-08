// 帳號與發文時段的資料庫動作, on a throwaway database: connect (and reconnect), list, settings, remove with its
// posts and rules, tokens, and where 加入排程 puts a post. Written before the move to Drizzle.
// Run: npm run test:accounts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-accounts-'));
process.env.THREADS_DATA_DIR = root;
process.env.TOKEN_ENCRYPTION_KEY = 'k'.repeat(40);

async function main() {
  const { initDB, getDb } = await import('../lib/db');
  const accounts = await import('../lib/accounts');
  const slots = await import('../lib/slots');
  const { createScheduledPost } = await import('../lib/manual-posts');
  initDB();
  const db = getDb();
  const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const DAY = 86_400_000;
  const far = Date.now() + 50 * DAY;

  // connect: a new row, read back without the token
  const t = accounts.upsertAccount('me', { platform: 'threads', threadsUserId: 'u1', username: 'brand', token: 'tok-1', expiresAt: far });
  assert.deepEqual(Object.keys(t), ['id', 'platform', 'threads_user_id', 'username', 'display_name', 'avatar_url', 'persona', 'post_slots',
    'queue_gap', 'quiet_start', 'quiet_end', 'stats_error', 'expires_at', 'created_at', 'updated_at'], 'never hands out the token');
  assert.deepEqual(plain({ ...t, created_at: 0, updated_at: 0 }), {
    id: t.id, platform: 'threads', threads_user_id: 'u1', username: 'brand', display_name: '', avatar_url: '', persona: '', post_slots: '',
    queue_gap: 0, quiet_start: 60, quiet_end: 480, stats_error: '', expires_at: far, created_at: 0, updated_at: 0,
  });

  // reconnect the same account: same row, new name/token, the 要重新授權 note cleared, settings kept
  assert.ok(accounts.setPersona('me', t.id, 'my voice'));
  db.prepare("UPDATE threads_accounts SET stats_error = 'needs auth' WHERE id = ?").run(t.id);
  const again = accounts.upsertAccount('me', { threadsUserId: 'u1', username: 'brand2', token: 'tok-2', expiresAt: far + 1 });
  assert.equal(again.id, t.id);
  assert.deepEqual([again.username, again.stats_error, again.persona, again.expires_at], ['brand2', '', 'my voice', far + 1]);
  assert.equal(again.created_at, t.created_at, 'first connect time kept');

  // list: own only, youtube → threads → instagram (platform DESC), then by connect time
  const ig = accounts.upsertAccount('me', { platform: 'instagram', threadsUserId: 'i1', username: 'brand', token: 'x', expiresAt: far });
  const yt = accounts.upsertAccount('me', { platform: 'youtube', threadsUserId: 'y1', username: 'chan', token: 'refresh', expiresAt: null });
  const other = accounts.upsertAccount('them', { threadsUserId: 'u9', username: 'other', token: 'x', expiresAt: far });
  assert.deepEqual(accounts.listAccounts('me').map(a => a.id), [yt.id, t.id, ig.id]);
  assert.deepEqual(accounts.listAccounts('nobody'), []);

  // settings: only on your own account
  assert.equal(accounts.setPersona('them', t.id, 'x'), false);
  assert.ok(accounts.setPostSlots('me', t.id, '09:00,21:00'));
  db.prepare('UPDATE threads_accounts SET queue_gap = 90 WHERE id = ?').run(t.id);
  assert.ok(accounts.setPostSlots('me', t.id, '10:00'));
  assert.deepEqual(plain(accounts.listAccounts('me').find(a => a.id === t.id)!).queue_gap, 0, 'saving 時段 leaves 每隔 N');
  assert.equal(accounts.setPostSlots('them', t.id, '10:00'), false);
  assert.ok(accounts.ownsAccount('me', t.id));
  assert.equal(accounts.ownsAccount('them', t.id), false);

  // tokens: a fresh one comes back decrypted; an expired one asks to reconnect; a missing account says so
  assert.deepEqual(plain(await accounts.getAccountToken(t.id)), { token: 'tok-2', platform: 'threads', userId: 'u1', username: 'brand2' });
  db.prepare('UPDATE threads_accounts SET expires_at = ? WHERE id = ?').run(Date.now() - 1000, ig.id);
  assert.match((await accounts.getAccountToken(ig.id) as { error: string }).error, /授權過期/);
  assert.deepEqual(await accounts.getAccountToken(9999), { error: '找不到這個帳號，可能已經移除' });
  db.prepare("UPDATE threads_accounts SET encrypted_token = 'garbage' WHERE id = ?").run(other.id);
  assert.match((await accounts.getAccountToken(other.id) as { error: string }).error, /權杖解不開/);
  await accounts.refreshExpiringTokens(); // nothing inside the refresh window: no network, no change

  // where 加入排程 goes: daily 時段 (10:00 Taipei) after the last queued one
  const slotAt = (iso: string) => Date.parse(iso + '+08:00');
  const now = slotAt('2026-12-08T12:00:00');
  assert.equal(slots.nextQueueSlot(t.id, now), slotAt('2026-12-09T10:00:00'));
  const q1 = createScheduledPost('me', t.id, 'q1', slotAt('2026-12-09T10:00:00'), [], 'post', true);
  assert.equal(slots.nextQueueSlot(t.id, now), slotAt('2026-12-10T10:00:00'), 'after the last queued one');
  // the API's own 時段 win, counted after any waiting post of the account
  assert.equal(slots.nextSlotForAccount(t.id, '18:00', now), slotAt('2026-12-09T18:00:00'));
  assert.equal(slots.nextSlotForAccount(t.id, undefined, now), slotAt('2026-12-10T10:00:00'), 'none given: the account rule');

  // 每隔 N: N after the last waiting post; with none, N after the last one that went out; never sooner than now + 5 min
  db.prepare('UPDATE threads_accounts SET queue_gap = 120, quiet_start = 0, quiet_end = 0 WHERE id = ?').run(ig.id);
  db.prepare('UPDATE threads_accounts SET expires_at = ? WHERE id = ?').run(far, ig.id);
  assert.equal(slots.nextQueueSlot(ig.id, now), now + 5 * 60_000, 'nothing before: soon');
  const sent = createScheduledPost('me', ig.id, 'sent', now - DAY);
  db.prepare("UPDATE scheduled_posts SET status = 'posted', posted_at = ? WHERE id = ?").run(now - 30 * 60_000, sent);
  assert.equal(slots.nextQueueSlot(ig.id, now), now + 90 * 60_000, '2 h after the last one that went out');
  createScheduledPost('me', ig.id, 'waiting', now + 3 * 3_600_000);
  assert.equal(slots.nextQueueSlot(ig.id, now), now + 5 * 3_600_000, '2 h after the waiting one');

  // reflow (daily): a post in 'publishing' holds its time, the line starts after it
  const q2 = createScheduledPost('me', t.id, 'q2', slotAt('2026-12-10T10:00:00'), [], 'post', true);
  db.prepare("UPDATE scheduled_posts SET status = 'publishing' WHERE id = ?").run(q1);
  assert.equal(slots.reflowQueue(t.id, now), 1);
  const at = (id: number) => (db.prepare('SELECT scheduled_at FROM scheduled_posts WHERE id = ?').get(id) as { scheduled_at: number }).scheduled_at;
  assert.equal(at(q2), slotAt('2026-12-10T10:00:00'));
  db.prepare("UPDATE scheduled_posts SET status = 'scheduled' WHERE id = ?").run(q1);
  db.prepare('UPDATE scheduled_posts SET scheduled_at = ? WHERE id = ?').run(slotAt('2026-12-20T10:00:00'), q1);
  assert.equal(slots.reflowQueue(t.id, now), 2);
  assert.deepEqual([at(q1), at(q2)], [slotAt('2026-12-10T10:00:00'), slotAt('2026-12-09T10:00:00')], 'time order (q2 is earlier), closing the gap');
  assert.equal(slots.reflowQueue(t.id, now, undefined, true), 2);
  assert.deepEqual([at(q1), at(q2)], [slotAt('2026-12-09T10:00:00'), slotAt('2026-12-10T10:00:00')], '重排: written order');
  assert.equal(slots.reflowQueue(other.id, now), 0, 'no queue: nothing to do');

  // remove: its waiting posts are cancelled with a reason, its auto-reply rules go, posted history stays
  db.prepare("INSERT INTO auto_reply_rules (owner_id, account_id, keywords, replies, active_since, created_at) VALUES ('me', ?, '[\"hi\"]', '[\"hello\"]', ?, ?)").run(ig.id, now, now);
  assert.equal(accounts.removeAccount('them', ig.id), false);
  assert.ok(accounts.removeAccount('me', ig.id));
  assert.equal(accounts.ownsAccount('me', ig.id), false);
  const left = db.prepare('SELECT status, error FROM scheduled_posts WHERE account_id = ? ORDER BY id').all(ig.id).map(r => ({ ...r }));
  assert.deepEqual(left, [{ status: 'posted', error: null }, { status: 'cancelled', error: '帳號已移除' }]);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM auto_reply_rules WHERE account_id = ?').get(ig.id) as { n: number }).n, 0);
  assert.equal(accounts.removeAccount('me', ig.id), false, 'already gone');

  db.close();
  console.log('accounts: all passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may still hold the db file */ }
});
