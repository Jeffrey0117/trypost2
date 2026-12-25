// 排程發文的每個資料庫動作, on a throwaway database: list, info, cancel, edit, reschedule, calendar, cross-post,
// and the stuck-publishing cleanup. Written before the move to Drizzle so the move can be checked against it.
// Run: npm run test:posts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-posts-'));
process.env.THREADS_DATA_DIR = root;

async function main() {
  const { initDB, getDb, setSetting } = await import('../lib/db');
  const posts = await import('../lib/manual-posts');
  initDB();
  const db = getDb();
  const now = Date.now();
  const HOUR = 3_600_000;
  // node:sqlite rows have no prototype; compare contents only
  const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const addAccount = (owner: string, platform: string, username: string) =>
    Number(db.prepare('INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(owner, platform, username + platform, username, 'x', now, now).lastInsertRowid);
  const threads = addAccount('me', 'threads', 'Brand');
  const ig = addAccount('me', 'instagram', 'brand');
  const yt = addAccount('me', 'youtube', 'chan');
  const theirs = addAccount('them', 'threads', 'other');

  // create: only on your own account
  assert.throws(() => posts.createScheduledPost('me', theirs, 'x', now + HOUR), /找不到這個帳號/);
  const a = posts.createScheduledPost('me', threads, 'first', now + HOUR, ['a.jpg'], 'post', false, ['r1', 'r2']);
  const b = posts.createScheduledPost('me', threads, 'second', now + 2 * HOUR);
  const c = posts.createScheduledPost('them', theirs, 'not mine', now + HOUR);
  assert.ok(a > 0 && b > a && c > b);

  // list: own posts only, waiting ones first, newest time first; media and replies come back as arrays
  const listed = posts.listScheduledPosts('me');
  assert.deepEqual(listed.map(p => p.id), [b, a]);
  const first = listed.find(p => p.id === a)!;
  assert.deepEqual(
    plain({ ...first, created_at: 0 }),
    { id: a, account_id: threads, username: 'Brand', platform: 'threads', text: 'first', media: ['a.jpg'], kind: 'post', queued: 0,
      scheduled_at: now + HOUR, status: 'scheduled', threads_url: null, error: null, replies: ['r1', 'r2'], reply_error: null, title: '', board: '', created_at: 0, posted_at: null },
  );
  db.prepare("UPDATE scheduled_posts SET status = 'posted', posted_at = ? WHERE id = ?").run(now, b);
  assert.deepEqual(posts.listScheduledPosts('me').map(p => p.id), [a, b], 'posted ones go after the waiting ones');
  assert.deepEqual(posts.listScheduledPosts('me', 0).map(p => p.id), [a], 'the limit is for finished posts; waiting ones always all show');
  db.prepare("UPDATE scheduled_posts SET media = 'not json' WHERE id = ?").run(b);
  assert.deepEqual(posts.listScheduledPosts('me').find(p => p.id === b)!.media, [], 'broken media reads as none');

  // info: platform, media count, the stored video's length
  const vid = 'v'.repeat(32) + '.mp4';
  db.prepare('INSERT INTO media (name, owner_id, created_at, duration) VALUES (?, ?, ?, ?)').run(vid, 'me', now, 42.5);
  const v = posts.createScheduledPost('me', yt, 'a video', now + HOUR, [vid]);
  assert.deepEqual(plain(posts.ownedPostInfo('me', v)), { platform: 'youtube', mediaCount: 1, videoSeconds: 42.5, kind: 'post' });
  assert.deepEqual(plain(posts.ownedPostInfo('me', a)), { platform: 'threads', mediaCount: 1, videoSeconds: 0, kind: 'post' });
  assert.equal(posts.ownedPostInfo('them', a), null);

  // status for the owner's tools: only own ids
  assert.deepEqual(plain(posts.getOwnedPosts('me', [a, c])), [{ id: a, status: 'scheduled', error: null, threads_url: null, scheduled_at: now + HOUR }]);
  assert.deepEqual(posts.getOwnedPosts('me', []), []);

  // edit: words, time, replies, media; refused when not yours or already posted
  assert.equal(posts.updateScheduledPost('them', a, 'x', now + HOUR), false);
  assert.equal(posts.updateScheduledPost('me', b, 'x', now + HOUR), false, 'posted cannot be edited');
  assert.ok(posts.updateScheduledPost('me', a, 'first edited', now + 3 * HOUR, ['only'], ['b.jpg']));
  const edited = posts.listScheduledPosts('me').find(p => p.id === a)!;
  assert.deepEqual([edited.text, edited.scheduled_at, edited.replies, edited.media], ['first edited', now + 3 * HOUR, ['only'], ['b.jpg']]);
  assert.ok(posts.updateScheduledPost('me', a, 'again', now + 3 * HOUR));
  assert.deepEqual(posts.listScheduledPosts('me').find(p => p.id === a)!.replies, ['only'], 'no replies given = keep them');

  // a failed post can be edited back into the line
  db.prepare("UPDATE scheduled_posts SET status = 'failed', error = 'boom' WHERE id = ?").run(a);
  assert.ok(posts.updateScheduledPost('me', a, 'retry', now + 3 * HOUR));
  assert.deepEqual(posts.getOwnedPosts('me', [a]).map(p => [p.status, p.error]), [['scheduled', null]]);

  // reschedule: new time, leaves the queue
  db.prepare('UPDATE scheduled_posts SET queued = 1 WHERE id = ?').run(a);
  assert.ok(posts.reschedulePost('me', a, now + 4 * HOUR));
  assert.deepEqual(posts.listScheduledPosts('me').find(p => p.id === a)!.queued, 0);
  assert.equal(posts.reschedulePost('them', a, now), false);

  // calendar: by posted time if posted, else scheduled time; no cancelled
  const cal = posts.listPostsInRange('me', now - HOUR, now + 5 * HOUR);
  assert.deepEqual(cal.map(p => p.id), [b, v, a]);
  assert.equal('replies' in cal[0], false, 'calendar rows carry no replies');
  assert.deepEqual(posts.listPostsInRange('me', now + 3.5 * HOUR, now + 5 * HOUR).map(p => p.id), [a]);

  // cross-post: same text to the other platform's account with the same name (any case)
  const crossed = posts.crossPost('me', a, ['c.jpg']);
  assert.ok(!('error' in crossed));
  assert.deepEqual({ platform: crossed.platform, username: crossed.username }, { platform: 'instagram', username: 'brand' });
  assert.deepEqual(posts.listScheduledPosts('me').find(p => p.id === crossed.id)!.account_id, ig);
  assert.deepEqual(posts.crossPost('me', v), { error: 'YouTube 的片不能轉發' });
  assert.deepEqual(posts.crossPost('them', a), { error: '找不到這篇' });

  // cancel: gone from the list; posted ones stay
  assert.equal(posts.cancelScheduledPost('them', a), false);
  assert.ok(posts.cancelScheduledPost('me', a));
  assert.equal(posts.cancelScheduledPost('me', b), false, 'posted stays');
  assert.ok(!posts.listScheduledPosts('me').some(p => p.id === a));
  assert.deepEqual(posts.listPostsInRange('me', now - HOUR, now + 5 * HOUR).map(p => p.id), [b, crossed.id, v], 'the cross-post went out now');

  // 每隔 N 重排: all waiting posts of the account join the line
  const q1 = posts.createScheduledPost('me', ig, 'q1', now + 10 * HOUR);
  const q2 = posts.createScheduledPost('me', ig, 'q2', now + 20 * HOUR);
  assert.equal(posts.respaceScheduledPosts('them', ig, 60, 60, 480), 0, 'not yours');
  assert.ok(posts.respaceScheduledPosts('me', ig, 60, 0, 0) >= 2);
  const [r1, r2] = [q1, q2].map(id => posts.listScheduledPosts('me').find(p => p.id === id)!);
  assert.deepEqual([r1.queued, r2.queued], [1, 1]);
  assert.equal(r2.scheduled_at - r1.scheduled_at, 60 * 60_000);
  const acct = db.prepare('SELECT queue_gap, quiet_start, quiet_end FROM threads_accounts WHERE id = ?').get(ig) as Record<string, number>;
  assert.deepEqual({ ...acct }, { queue_gap: 60, quiet_start: 0, quiet_end: 0 });

  // stuck in 'publishing' for over 30 minutes: never sent → back in line; sent → 'unknown' with where to check
  const stuckA = posts.createScheduledPost('me', yt, 'stuck not sent', now + 50 * HOUR);
  const stuckB = posts.createScheduledPost('me', yt, 'stuck sent', now + 50 * HOUR);
  const old = now - HOUR;
  db.prepare("UPDATE scheduled_posts SET status = 'publishing', attempted_at = ? WHERE id = ?").run(old, stuckA);
  db.prepare("UPDATE scheduled_posts SET status = 'publishing', attempted_at = ?, publish_sent_at = ? WHERE id = ?").run(old, old, stuckB);
  await posts.publishDuePosts();
  assert.deepEqual(posts.getOwnedPosts('me', [stuckA, stuckB]).map(p => [p.status, p.error]), [
    ['scheduled', null],
    ['unknown', '發文中途中斷，請到 YouTube 確認有沒有發出'],
  ]);

  // kill switch: nothing moves
  db.prepare("UPDATE scheduled_posts SET status = 'publishing', attempted_at = ? WHERE id = ?").run(old, stuckA);
  setSetting('kill_switch', 'true');
  await posts.publishDuePosts();
  assert.equal(posts.getOwnedPosts('me', [stuckA])[0].status, 'publishing');

  // delete a published post: Threads only, own only, gone on Threads first, then out of the lists
  const removed: Array<[number, string]> = [];
  const fakeRemove = async (accountId: number, threadsId: string) => { removed.push([accountId, threadsId]); return { ok: true as const }; };
  const out = posts.createScheduledPost('me', threads, 'published', now - HOUR);
  db.prepare("UPDATE scheduled_posts SET status = 'posted', threads_id = 'T123', posted_at = ? WHERE id = ?").run(now, out);
  const igOut = posts.createScheduledPost('me', ig, 'ig published', now - HOUR, ['a.jpg']);
  db.prepare("UPDATE scheduled_posts SET status = 'posted', threads_id = 'IG9', posted_at = ? WHERE id = ?").run(now, igOut);
  const theirsOut = posts.createScheduledPost('them', theirs, 'theirs', now - HOUR);
  db.prepare("UPDATE scheduled_posts SET status = 'posted', threads_id = 'T999', posted_at = ? WHERE id = ?").run(now, theirsOut);
  assert.ok('error' in await posts.deletePublishedPost('me', theirsOut, fakeRemove), 'not someone else\'s');
  assert.match((await posts.deletePublishedPost('me', igOut, fakeRemove) as { error: string }).error, /App 裡刪/);
  assert.deepEqual(removed, [], 'nothing sent for refused ones');
  const failing = async () => ({ error: 'Meta said no' });
  assert.deepEqual(await posts.deletePublishedPost('me', out, failing), { error: 'Meta said no' });
  assert.equal(posts.getOwnedPosts('me', [out])[0].status, 'posted', 'stays when Threads did not delete it');
  assert.deepEqual(await posts.deletePublishedPost('me', out, fakeRemove), { ok: true });
  assert.deepEqual(removed, [[threads, 'T123']]);
  assert.ok(!posts.listScheduledPosts('me').some(p => p.id === out), 'gone from the list');
  assert.ok('error' in await posts.deletePublishedPost('me', out, fakeRemove), 'twice = not found');

  // 轉發 a published post again: Threads only, own only, marked only when Threads took it, once
  const sent: Array<[number, string]> = [];
  const fakeRepost = async (accountId: number, threadsId: string) => { sent.push([accountId, threadsId]); return { ok: true as const }; };
  const good = posts.createScheduledPost('me', threads, 'did well', now - HOUR);
  db.prepare("UPDATE scheduled_posts SET status = 'posted', threads_id = 'T777', posted_at = ? WHERE id = ?").run(now, good);
  assert.ok('error' in await posts.repostPublishedPost('me', theirsOut, fakeRepost), 'not someone else\'s');
  assert.match((await posts.repostPublishedPost('me', igOut, fakeRepost) as { error: string }).error, /只能轉發 Threads/);
  assert.deepEqual(sent, [], 'nothing sent for refused ones');
  assert.deepEqual(await posts.repostPublishedPost('me', good, async () => ({ error: 'Meta said no' })), { error: 'Meta said no' });
  assert.deepEqual(await posts.repostPublishedPost('me', good, fakeRepost), { ok: true });
  assert.deepEqual(sent, [[threads, 'T777']]);
  assert.match((await posts.repostPublishedPost('me', good, fakeRepost) as { error: string }).error, /已經轉發過/);
  assert.equal(sent.length, 1, 'twice = not sent again');

  db.close();
  console.log('manual posts: all passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may still hold the db file */ }
});
