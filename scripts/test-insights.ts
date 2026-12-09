// 成效那塊的資料庫動作, on a throwaway database with Meta faked: the overview page, the report (platforms, totals,
// the period before, follower cards), recording followers and post numbers, and push subscriptions.
// Written before the move to Drizzle. Run: npm run test:insights
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-insights-'));
process.env.THREADS_DATA_DIR = root;
process.env.TOKEN_ENCRYPTION_KEY = 'k'.repeat(40);

// Meta, faked: followers 1234 (Threads) / 567 (IG); post numbers by media id; 'gone' = deleted post; 'denied' = no permission
const realFetch = globalThis.fetch;
let threadsFollowers = 1111;
globalThis.fetch = (async (input: string | URL) => {
  const url = new URL(String(input));
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.pathname.endsWith('/threads_insights')) return reply({ data: [{ name: 'followers_count', total_value: { value: threadsFollowers } }] });
  if (url.pathname.endsWith('/me')) return reply({ followers_count: 567 });
  const media = url.pathname.split('/').at(-2);
  if (media === 'gone') return reply({ error: { message: 'Object does not exist' } }, 400);
  if (media === 'denied') return reply({ error: { message: 'Application does not have permission for this action' } }, 403);
  if (url.searchParams.get('metric')?.startsWith('views,likes,replies')) {
    return reply({ data: [{ name: 'views', values: [{ value: 100 }] }, { name: 'likes', values: [{ value: 7 }] }, { name: 'replies', values: [{ value: 3 }] },
      { name: 'reposts', values: [{ value: 1 }] }, { name: 'quotes', values: [{ value: 1 }] }, { name: 'shares', values: [{ value: 2 }] }] });
  }
  return reply({ data: [{ name: 'views', values: [{ value: 50 }] }, { name: 'likes', values: [{ value: 5 }] }, { name: 'comments', values: [{ value: 2 }] },
    { name: 'shares', values: [{ value: 1 }] }, { name: 'saved', values: [{ value: 4 }] }] });
}) as typeof fetch;

async function main() {
  const { initDB, getDb } = await import('../lib/db');
  const { upsertAccount } = await import('../lib/accounts');
  const { createScheduledPost } = await import('../lib/manual-posts');
  const { saveRule, claimComment, finishComment } = await import('../lib/auto-reply-store');
  const { ownerOverview } = await import('../lib/stats');
  const { buildReport } = await import('../lib/insights-report');
  const { recordFollowers, refreshPostMetrics, taipeiDay } = await import('../lib/insights');
  const push = await import('../lib/push');
  initDB();
  const db = getDb();
  const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const DAY = 86_400_000;
  const now = Date.parse('2026-12-08T12:00:00+08:00');
  const far = Date.now() + 50 * DAY;

  const t = upsertAccount('me', { platform: 'threads', threadsUserId: 't1', username: 'brand', token: 'tok', expiresAt: far });
  const ig = upsertAccount('me', { platform: 'instagram', threadsUserId: 'i1', username: 'brand', token: 'tok', expiresAt: far });
  const yt = upsertAccount('me', { platform: 'youtube', threadsUserId: 'y1', username: 'chan', token: 'tok', expiresAt: null });
  const theirs = upsertAccount('them', { platform: 'threads', threadsUserId: 'x1', username: 'other', token: 'tok', expiresAt: far });
  db.prepare('UPDATE threads_accounts SET expires_at = ? WHERE id = ?').run(now - 1, theirs.id);

  // posts: two Threads (one 2 days ago, one 10 days ago), one IG today, one Threads 40 days ago, one waiting, one failed, one of theirs
  const posted = (account: number, mediaId: string, at: number, kind: 'post' | 'story' = 'post') => {
    const id = createScheduledPost(account === theirs.id ? 'them' : 'me', account, 'p ' + mediaId, Date.now() + DAY, [], kind);
    db.prepare("UPDATE scheduled_posts SET status = 'posted', posted_at = ?, threads_id = ? WHERE id = ?").run(at, mediaId, id);
    return id;
  };
  const p1 = posted(t.id, 'm1', now - 2 * DAY);
  const p2 = posted(t.id, 'gone', now - 10 * DAY);
  const p3 = posted(ig.id, 'm3', now - 3_600_000);
  const p4 = posted(t.id, 'm4', now - 40 * DAY);
  posted(ig.id, 'story1', now - 3_600_000, 'story');
  posted(theirs.id, 'm9', now - DAY);
  createScheduledPost('me', t.id, 'waiting', Date.now() + DAY);
  const failed = createScheduledPost('me', ig.id, 'failed', Date.now() + DAY);
  db.prepare("UPDATE scheduled_posts SET status = 'failed' WHERE id = ?").run(failed);

  // post numbers: Threads sums reposts+quotes+shares; IG reads saves; a deleted post is remembered as tried; then fresh ones wait 6 h
  const old = posted(t.id, 'm5', now - 91 * DAY);
  await refreshPostMetrics(now);
  const metric = (id: number) => {
    const row = db.prepare('SELECT views, likes, comments, shares, saves, fetched_at FROM post_metrics WHERE post_id = ?').get(id);
    return row ? plain({ ...row }) : undefined;
  };
  assert.deepEqual(metric(p1), { views: 100, likes: 7, comments: 3, shares: 4, saves: 0, fetched_at: now });
  assert.deepEqual(metric(p3), { views: 50, likes: 5, comments: 2, shares: 1, saves: 4, fetched_at: now });
  assert.deepEqual(metric(p2), { views: 0, likes: 0, comments: 0, shares: 0, saves: 0, fetched_at: now }, 'deleted post: tried, zeros');
  assert.equal(metric(p4)!.views, 100, '40 days old is inside the 90-day window');
  const story = db.prepare("SELECT id FROM scheduled_posts WHERE threads_id = 'story1'").get() as { id: number };
  assert.equal(metric(old), undefined, 'over 90 days: not read');
  assert.equal(metric(story.id), undefined, 'stories: not read');
  db.prepare('UPDATE post_metrics SET views = 999 WHERE post_id = ?').run(p1);
  await refreshPostMetrics(now + 3_600_000);
  assert.equal(metric(p1)!.views, 999, 'read less than 6 h ago: not again');
  await refreshPostMetrics(now + 7 * 3_600_000);
  assert.equal(metric(p1)!.views, 100, 'after 6 h: read again, overwritten');

  // permission missing: the account gets 要重新授權, nothing else of it is read
  const denied = posted(ig.id, 'denied', now - DAY);
  await refreshPostMetrics(now + 14 * 3_600_000);
  assert.match((db.prepare('SELECT stats_error FROM threads_accounts WHERE id = ?').get(ig.id) as { stats_error: string }).stats_error, /permission/);
  assert.equal(metric(denied), undefined);

  // followers: one row per account per Taipei day, the last reading wins; a good reading clears 要重新授權; YouTube skipped
  await recordFollowers(now);
  threadsFollowers = 1234;
  await recordFollowers(now + 60_000);
  const followers = plain(db.prepare('SELECT account_id, day, followers, recorded_at FROM account_followers ORDER BY account_id').all());
  assert.deepEqual(followers, [
    { account_id: t.id, day: taipeiDay(now), followers: 1234, recorded_at: now + 60_000 },
    { account_id: ig.id, day: taipeiDay(now), followers: 567, recorded_at: now + 60_000 },
  ]);
  assert.equal((db.prepare('SELECT stats_error FROM threads_accounts WHERE id = ?').get(ig.id) as { stats_error: string }).stats_error, '');
  db.prepare('INSERT INTO account_followers (account_id, day, followers, recorded_at) VALUES (?, ?, ?, ?)').run(t.id, taipeiDay(now - 3 * DAY), 1200, now - 3 * DAY);
  db.prepare('INSERT INTO account_followers (account_id, day, followers, recorded_at) VALUES (?, ?, ?, ?)').run(t.id, taipeiDay(now - 20 * DAY), 1000, now - 20 * DAY);

  // auto-replies: 2 sent today, 1 partial, 1 failed, 1 skipped; and comments seen
  const rule = saveRule('me', { accountId: t.id, enabled: true, keywords: ['價格'], replies: ['hi'], dmText: '', oncePerUser: false });
  assert.ok(!('error' in rule));
  const logged = (c: string, status: 'sent' | 'partial' | 'failed' | 'skipped', at: number) => {
    claimComment(rule.id, c, 'u' + c, 'x', status === 'skipped' ? 'skipped' : 'pending');
    if (status !== 'skipped') finishComment(rule.id, c, status, null);
    db.prepare('UPDATE auto_reply_log SET created_at = ? WHERE comment_id = ?').run(at, c);
  };
  logged('c1', 'sent', now - 3_600_000);
  logged('c2', 'sent', now - 2 * DAY);
  logged('c3', 'partial', now - 5 * DAY);
  logged('c4', 'failed', now - DAY);
  logged('c5', 'skipped', now - DAY);
  const seen = (id: string, account: number, at: number) => db.prepare('INSERT INTO seen_comments (account_id, comment_id, commented_at, seen_at) VALUES (?, ?, ?, ?)').run(account, id, at, at);
  seen('s1', t.id, Date.parse('2026-12-07T21:30:00+08:00')); // Monday 21:00
  seen('s2', ig.id, Date.parse('2026-12-07T21:10:00+08:00'));
  seen('s3', t.id, now - 40 * DAY);
  seen('s4', theirs.id, now - DAY);

  // the overview page
  const o = ownerOverview('me', now);
  assert.deepEqual(o.accounts, { total: 3, expired: 0 });
  assert.deepEqual([o.posts.posted, o.posts.scheduled, o.posts.failed], [7, 1, 1]);
  assert.deepEqual(o.posts.byPlatform, { threads: 2, instagram: 3 });
  assert.equal(o.posts.daily.reduce((n, d) => n + d.count, 0), 5);
  assert.deepEqual([o.replies.rules, o.replies.replied24h, o.replies.replied30d, o.replies.failed30d, o.replies.comments30d], [1, 1, 3, 1, 2]);
  assert.deepEqual(plain(o.replies.topRules), [{ id: rule.id, username: 'brand', platform: 'threads', keywords: ['價格'], count: 3 }]);
  assert.equal(o.heatmap[1][21], 2, 'Monday 21:00: two comments');
  assert.deepEqual(ownerOverview('them', now).accounts, { total: 1, expired: 1 });
  assert.deepEqual(ownerOverview('nobody', now).posts, { posted: 0, scheduled: 0, failed: 0, daily: ownerOverview('nobody', now).posts.daily, byPlatform: { threads: 0, instagram: 0 } });

  // the report: last 7 days vs the 7 before
  const r = buildReport('me', '7d', now);
  assert.deepEqual(plain(r.platforms), [
    { platform: 'threads', posts: 1, views: 100, likes: 7, comments: 3, shares: 4, saves: 0 },
    { platform: 'instagram', posts: 3, views: 50, likes: 5, comments: 2, shares: 1, saves: 4 },
  ]);
  assert.deepEqual(plain(r.totals), { posts: 4, interactions: 7 + 3 + 4 + 5 + 2 + 1 + 4, autoReplies: 2 });
  assert.deepEqual(plain(r.previous), { posts: 1, interactions: 0, autoReplies: 0 });
  const card = r.followers.find(f => f.accountId === t.id)!;
  assert.deepEqual(plain({ current: card.current, change: card.change, since: card.since, series: card.series.map(s => s.followers) }),
    { current: 1234, change: 34, since: taipeiDay(now - 20 * DAY), series: [1200, 1234] });
  assert.deepEqual(r.followers.map(f => f.accountId), [yt.id, t.id, ig.id], 'same order as the accounts page');
  assert.deepEqual(plain(r.followers.find(f => f.accountId === yt.id)), { accountId: yt.id, username: 'chan', platform: 'youtube', avatar: '', statsError: '', current: null, change: null, since: null, series: [] });
  assert.deepEqual(plain(buildReport('them', '30d', now).totals), { posts: 1, interactions: 0, autoReplies: 0 });
  // 表現最好的: most views first, only posts that have numbers, only this period, own only; 轉發過的 says so
  assert.deepEqual(r.topPosts.map(x => [x.id, x.platform, x.views, x.reposted]), [[p1, 'threads', 100, false], [p3, 'instagram', 50, false]]);
  db.prepare('UPDATE scheduled_posts SET reposted_at = ? WHERE id = ?').run(now, p1);
  assert.equal(buildReport('me', '7d', now).topPosts[0].reposted, true);
  assert.deepEqual(buildReport('them', '30d', now).topPosts, []);

  // push subscriptions: save (again = move to the new owner), check, remove; account owner lookup
  const sub = { endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } };
  push.saveSubscription('me', sub);
  assert.ok(push.hasSubscription('me', sub.endpoint));
  push.saveSubscription('them', { ...sub, keys: { p256dh: 'p2', auth: 'a2' } });
  assert.equal(push.hasSubscription('me', sub.endpoint), false, 'the browser now belongs to the other login');
  assert.equal((db.prepare('SELECT keys FROM push_subscriptions WHERE endpoint = ?').get(sub.endpoint) as { keys: string }).keys, JSON.stringify({ p256dh: 'p2', auth: 'a2' }));
  push.removeSubscription('me', sub.endpoint);
  assert.ok(push.hasSubscription('them', sub.endpoint), 'cannot remove someone else’s');
  push.removeSubscription('them', sub.endpoint);
  assert.equal(push.hasSubscription('them', sub.endpoint), false);
  assert.equal(push.accountOwner(t.id), 'me');
  assert.equal(push.accountOwner(9999), null);

  db.close();
  console.log('insights: all passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  globalThis.fetch = realFetch;
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may still hold the db file */ }
});
