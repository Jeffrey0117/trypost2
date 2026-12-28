// 腳本發文 on a throwaway database: 連線碼, claiming, reports, going quiet, and above all that nothing is ever sent twice.
// Run: npm run test:script
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-script-'));
process.env.THREADS_DATA_DIR = root;
process.env.TOKEN_ENCRYPTION_KEY = 'k'.repeat(40);

async function main() {
  const { initDB, getDb, setSetting } = await import('../lib/db');
  const accounts = await import('../lib/accounts');
  const profiles = await import('../lib/script-profiles');
  const jobs = await import('../lib/script-jobs');
  const posts = await import('../lib/manual-posts');
  const { articleUrl, parsePostExtras } = await import('../lib/script-platforms');
  initDB();
  const db = getDb();
  const MIN = 60_000;
  const URL_OK = 'https://www.dcard.tw/f/mood/p/123456789';
  const good = <T>(r: { ok: T } | { error: string }): T => { assert.ok('ok' in r, 'error' in r ? r.error : ''); return (r as { ok: T }).ok; };
  const bad = (r: object, like: RegExp) => { assert.ok('error' in r); assert.match((r as { error: string }).error, like); };
  const row = (id: number) => ({ ...db.prepare('SELECT status, error, threads_url, publish_sent_at FROM scheduled_posts WHERE id = ?').get(id) }) as { status: string; error: string | null; threads_url: string | null; publish_sent_at: number | null };

  // 連線碼: only its hash is stored; a new one retires the old; revoked = nobody
  const made = good(profiles.createProfile('me', '主號瀏覽器'));
  assert.equal(profiles.profileOfToken(made.token)?.id, made.id);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM script_profiles').all()).includes(made.token), 'the code itself is not in the database');
  bad(profiles.createProfile('me', '主號瀏覽器'), /同名/);
  bad(profiles.createProfile('me', ' '), /名稱/);
  bad(profiles.renewToken('them', made.id), /找不到/);
  const fresh = good(profiles.renewToken('me', made.id));
  assert.equal(profiles.profileOfToken(made.token), null, 'the old code stops working');
  assert.equal(profiles.profileOfToken(fresh.token)?.ownerId, 'me');
  bad(profiles.revokeToken('them', made.id), /找不到/);
  good(profiles.revokeToken('me', made.id));
  assert.equal(profiles.profileOfToken(fresh.token), null, 'revoked');
  assert.equal(profiles.listProfiles('me')[0].connected, false);
  assert.equal(profiles.profileOfToken(''), null);

  // accounts: one per site per browser profile, own profiles only
  const two = good(profiles.createProfile('me', '朋友的瀏覽器'));
  const acct = good(profiles.addScriptAccount('me', 'dcard', '@Jeff_Test', made.id)).id;
  const acct2 = good(profiles.addScriptAccount('me', 'dcard', 'friend', two.id)).id;
  bad(profiles.addScriptAccount('me', 'dcard', 'another', made.id), /已經有 @jeff_test/);
  bad(profiles.addScriptAccount('them', 'dcard', 'x', made.id), /找不到/);
  bad(profiles.addScriptAccount('me', 'dcard', '王小明', two.id), /@ 後面/);
  assert.deepEqual(profiles.listProfiles('me').map(p => p.accounts.map(a => a.username)), [['jeff_test'], ['friend']]);
  assert.match((await accounts.getAccountToken(acct) as { error: string }).error, /腳本/);

  // title, board, article address
  assert.deepEqual(parsePostExtras(' 標 題 ', '心情'), { title: '標 題', board: '心情' });
  bad(parsePostExtras('', '心情'), /標題/);
  bad(parsePostExtras('x', ''), /看板/);
  assert.deepEqual(articleUrl('dcard', `${URL_OK}?cid=1#b2`), { id: '123456789', url: URL_OK });
  for (const u of ['https://evil.tw/f/mood/p/1', 'https://www.dcard.tw.evil.tw/f/mood/p/1', 'https://www.dcard.tw/f/mood', 'javascript:alert(1)', 5]) assert.equal(articleUrl('dcard', u), null);
  bad(posts.validatePostInput({ accountId: acct, text: 'x', scheduledAt: null, platform: 'dcard', mediaCount: 1, videoSeconds: 9 }), /不能放影片/);

  const now = Date.now();
  const add = (account: number, title: string, at = now - MIN) => posts.createScheduledPost('me', account, `${title} 內文`, at, [], 'post', false, [], { title, board: '心情' });
  const claim = (profile = made.id, at = now) => jobs.claimJob(profile, 'dcard', at);
  const report = (j: { postId: number; claim: string }, stage: string, more: object = {}, at = now, profile = made.id) => jobs.reportJob(profile, { postId: j.postId, claim: j.claim, stage, ...more }, at);

  // the server's own publisher leaves these alone, due or asked for by id
  const a1 = add(acct, '第一篇');
  add(acct, '還沒到', now + 60 * MIN);
  await posts.publishDuePosts();
  await posts.publishDuePosts(a1);
  assert.equal(row(a1).status, 'scheduled');

  // claiming: own profile's account only, due only, once
  assert.equal(claim(two.id), null);
  assert.equal(jobs.countWaiting(made.id, 'dcard', now), 1);
  setSetting('kill_switch', 'true');
  assert.equal(claim(), null, '急停');
  setSetting('kill_switch', 'false');
  const j1 = claim()!;
  assert.deepEqual({ ...j1, claim: '' }, { postId: a1, claim: '', platform: 'dcard', username: 'jeff_test', title: '第一篇', board: '心情', text: '第一篇 內文', images: [] });
  assert.equal(claim(), null, 'already taken');

  // reports need the right claim and profile
  bad(report({ ...j1, claim: 'x' }, 'ready'), /不是你的/);
  bad(report(j1, 'ready', {}, now, two.id), /不是你的/);
  bad(report(j1, 'nonsense'), /格式/);
  good(report(j1, 'filling'));
  good(report(j1, 'ready'));

  // waiting for a person for an hour, still sending heartbeats: stays put (the 30-minute put-back rule must not touch it)
  db.prepare('UPDATE scheduled_posts SET attempted_at = ? WHERE id = ?').run(now - 60 * MIN, a1);
  await posts.publishDuePosts();
  assert.equal(row(a1).status, 'publishing');
  good(report(j1, 'sending'));
  assert.equal(row(a1).publish_sent_at, now);
  bad(report(j1, 'posted', { url: 'https://evil.tw/f/mood/p/1' }), /文章網址/);
  good(report(j1, 'posted', { url: URL_OK }));
  assert.deepEqual([row(a1).status, row(a1).threads_url], ['posted', URL_OK]);
  assert.equal(good(report(j1, 'stopped', { reason: 'late' })).status, 'posted', 'a posted post stays posted');

  // stopped before anything was sent: 失敗 with the reason; the owner's 重新發 keeps title and board, under a new claim
  const a2 = add(acct, '第二篇');
  const j2 = claim()!;
  assert.equal(good(report(j2, 'stopped', { reason: '登入的帳號不對' })).status, 'failed');
  assert.equal(row(a2).error, '登入的帳號不對');
  assert.equal(claim(), null, 'not picked up again by itself');
  assert.ok(posts.updateScheduledPost('me', a2, '改過', now - 1));
  bad(report(j2, 'ready'), /不是你的/);
  const j2b = claim()!;
  assert.deepEqual([j2b.postId, j2b.title, j2b.board, j2b.text], [a2, '第二篇', '心情', '改過']);
  bad(report(j2, 'posted', { url: URL_OK }), /不是你的/);

  // stopped after 發佈 was pressed: 待確認, not 失敗
  good(report(j2b, 'sending'));
  assert.equal(good(report(j2b, 'stopped', { reason: '跳出驗證' })).status, 'unknown');
  assert.match(row(a2).error!, /跳出驗證.*確認/);

  // gone quiet: 待確認, never back in line; coming back, or a late "it is out", still counts
  const a3 = add(acct, '第三篇');
  const j3 = claim()!;
  assert.equal(jobs.expireScriptJobs(now + 4 * MIN), 0);
  assert.equal(jobs.expireScriptJobs(now + 6 * MIN), 1);
  assert.equal(row(a3).status, 'unknown');
  assert.equal(claim(made.id, now + 7 * MIN), null, 'not handed out again');
  await posts.publishDuePosts();
  assert.equal(row(a3).status, 'unknown');
  good(report(j3, 'ready', {}, now + 8 * MIN));
  assert.equal(row(a3).status, 'publishing', 'the laptop woke up');
  assert.equal(jobs.expireScriptJobs(now + 20 * MIN), 1);
  assert.ok(posts.updateScheduledPost('me', a3, '第三篇 內文', now - 1), 'the owner put it back in line');
  good(report(j3, 'posted', { url: URL_OK }, now + 21 * MIN));
  assert.equal(row(a3).status, 'posted', 'it was out after all');
  assert.equal(claim(made.id, now + 22 * MIN), null, 'so it does not go out twice');

  // gone quiet, then rewritten: a late "it is out" is about the old words and must not swallow the new ones
  const a5 = add(acct, '舊內容');
  const j5 = claim()!;
  assert.equal(jobs.expireScriptJobs(now + 6 * MIN), 1);
  assert.ok(posts.updateScheduledPost('me', a5, '新內容', now - 1));
  bad(report(j5, 'posted', { url: URL_OK }), /不是你的/);
  assert.equal(row(a5).status, 'scheduled');
  const j5b = claim()!;
  assert.equal(j5b.text, '新內容');
  good(report(j5b, 'posted', { url: URL_OK }));

  // claiming is all or nothing: a post is never 'publishing' without a job that can expire
  const a6 = add(acct, '領到一半');
  db.exec("CREATE TRIGGER no_jobs BEFORE INSERT ON script_jobs BEGIN SELECT RAISE(ABORT, 'crash'); END");
  assert.throws(() => claim());
  assert.equal(row(a6).status, 'scheduled');
  db.exec('DROP TRIGGER no_jobs');
  good(report(claim()!, 'posted', { url: URL_OK }));

  // no way in without a title and a board (匯入, the tools' API)
  assert.throws(() => posts.createScheduledPost('me', acct, '沒標題', now), /標題/);

  // removing the account cancels what waits and frees the profile
  const a4 = add(acct2, '朋友的');
  assert.ok(accounts.removeAccount('me', acct2));
  assert.equal(row(a4).status, 'cancelled');
  good(profiles.addScriptAccount('me', 'dcard', 'friend2', two.id));

  db.close();
  console.log('script posting: all passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may still hold the db file */ }
});
