// 自動回覆的資料庫動作, on a throwaway database: save (new / edit / switch back on), list, one-post rules,
// delete with its log, the reply log, claiming a comment once, and the per-account numbers.
// Written before the move to Drizzle. Run: npm run test:autoreply
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-autoreply-'));
process.env.THREADS_DATA_DIR = root;

async function main() {
  const { initDB, getDb } = await import('../lib/db');
  const store = await import('../lib/auto-reply-store');
  const { createScheduledPost } = await import('../lib/manual-posts');
  const { removeAccount } = await import('../lib/accounts');
  initDB();
  const db = getDb();
  const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const now = Date.now();
  const addAccount = (owner: string, platform: string, username: string) =>
    Number(db.prepare('INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(owner, platform, username + platform, username, 'x', now, now).lastInsertRowid);
  const threads = addAccount('me', 'threads', 'brand');
  const ig = addAccount('me', 'instagram', 'brand');
  const theirs = addAccount('them', 'threads', 'other');
  const base = { enabled: true, keywords: ['價格', 'Link'], replies: ['已私訊你', '看私訊'], dmText: '連結在這', oncePerUser: true };

  // save, new: only on your own account; Threads cannot DM, so the DM text is dropped there
  assert.deepEqual(store.saveRule('them', { ...base, accountId: threads }), { error: '找不到這個帳號' });
  assert.deepEqual(store.saveRule('me', { ...base, accountId: threads, replies: [] }), { error: 'Threads 不能私訊，要填公開回覆' });
  const r1 = store.saveRule('me', { ...base, accountId: threads }) as import('../lib/auto-reply-store').AutoReplyRule;
  assert.ok(!('error' in r1));
  assert.deepEqual(plain({ ...r1, active_since: 0 }), {
    id: r1.id, account_id: threads, username: 'brand', platform: 'threads', enabled: true, keywords: ['價格', 'Link'], replies: ['已私訊你', '看私訊'],
    dm_text: '', once_per_user: true, last_error: null, active_since: 0, post_id: null, post_text: null,
  });
  assert.ok(r1.active_since >= now);
  const r2 = store.saveRule('me', { ...base, accountId: ig, oncePerUser: false }) as import('../lib/auto-reply-store').AutoReplyRule;
  assert.deepEqual([r2.dm_text, r2.once_per_user, r2.platform], ['連結在這', false, 'instagram'], 'IG keeps the DM');

  // a rule for one post shows that post's words
  const post = createScheduledPost('me', threads, '今晚小聚', now + 3_600_000);
  const r3 = store.saveRule('me', { ...base, accountId: threads, keywords: [], postId: post }) as import('../lib/auto-reply-store').AutoReplyRule;
  assert.deepEqual([r3.post_id, r3.post_text, r3.keywords], [post, '今晚小聚', []]);
  const rTheirs = store.saveRule('them', { ...base, accountId: theirs }) as import('../lib/auto-reply-store').AutoReplyRule;

  // list: own rules in the order made; the runner sees every switched-on rule of everyone
  assert.deepEqual(store.listRules('me').map(r => r.id), [r1.id, r2.id, r3.id]);
  assert.deepEqual(store.listRules('them').map(r => r.id), [rTheirs.id]);
  assert.equal(store.getRule('them', r1.id), null);

  // edit: switched off, then back on → only comments from now on; the error note is cleared on save
  store.setRuleError(r1.id, 'boom');
  assert.equal(store.getRule('me', r1.id)!.last_error, 'boom');
  const old = r1.active_since - 10_000;
  db.prepare('UPDATE auto_reply_rules SET active_since = ? WHERE id = ?').run(old, r1.id);
  const off = store.saveRule('me', { ...base, id: r1.id, accountId: threads, enabled: false, keywords: ['只剩這個'] }) as import('../lib/auto-reply-store').AutoReplyRule;
  assert.deepEqual([off.enabled, off.keywords, off.last_error, off.active_since], [false, ['只剩這個'], null, old], 'switching off keeps its start');
  assert.deepEqual(store.listEnabledRules().map(r => r.id).sort(), [r2.id, r3.id, rTheirs.id].sort());
  const on = store.saveRule('me', { ...base, id: r1.id, accountId: threads }) as import('../lib/auto-reply-store').AutoReplyRule;
  assert.ok(on.enabled && on.active_since > old, 'back on: starts fresh');
  const kept = store.saveRule('me', { ...base, id: r1.id, accountId: threads, replies: ['新說法'] }) as import('../lib/auto-reply-store').AutoReplyRule;
  assert.equal(kept.active_since, on.active_since, 'editing an on rule keeps its start');
  assert.deepEqual(store.saveRule('them', { ...base, id: r1.id, accountId: theirs }), { error: '找不到這條規則' });

  // claiming a comment: once per rule; skipped ones do not count as replied
  assert.ok(store.claimComment(r1.id, 'c1', 'amy', '多少錢 價格?', 'pending'));
  assert.equal(store.claimComment(r1.id, 'c1', 'amy', 'again', 'pending'), false, 'same comment twice: no');
  assert.ok(store.claimComment(r2.id, 'c1', 'amy', 'x', 'pending'), 'another rule may take it');
  assert.ok(store.alreadyRepliedTo(r1.id, 'amy'));
  assert.ok(store.claimComment(r1.id, 'c2', 'bob', 'y'.repeat(400), 'skipped'));
  assert.equal(store.alreadyRepliedTo(r1.id, 'bob'), false);
  store.finishComment(r1.id, 'c1', 'sent', null);
  store.finishComment(r2.id, 'c1', 'failed', 'no permission');
  assert.ok(store.claimComment(r3.id, 'c3', 'cat', 'z', 'pending'));
  store.finishComment(r3.id, 'c3', 'partial', 'dm failed');
  assert.ok(store.alreadyRepliedTo(r3.id, 'cat'), 'partial counts as replied');

  // the log: newest first, no skipped ones, own only, text cut to 300
  const setTime = (rule: number, comment: string, t: number) => db.prepare('UPDATE auto_reply_log SET created_at = ? WHERE rule_id = ? AND comment_id = ?').run(t, rule, comment);
  setTime(r3.id, 'c3', now + 3000); setTime(r1.id, 'c1', now + 2000); setTime(r2.id, 'c1', now + 1000);
  const log = store.listLog('me');
  assert.deepEqual(log.map(l => [l.rule_id, l.commenter, l.status]), [[r3.id, 'cat', 'partial'], [r1.id, 'amy', 'sent'], [r2.id, 'amy', 'failed']]);
  assert.deepEqual(plain(log[2]), { id: log[2].id, rule_id: r2.id, username: 'brand', platform: 'instagram', commenter: 'amy', comment_text: 'x', status: 'failed', error: 'no permission', created_at: log[2].created_at });
  assert.equal(store.listLog('me', 1).length, 1);
  assert.deepEqual(store.listLog('them'), []);
  assert.equal((db.prepare("SELECT comment_text FROM auto_reply_log WHERE comment_id = 'c2'").get() as { comment_text: string }).comment_text.length, 300);

  // numbers per account: rules switched on, comments answered (sent + partial)
  const stats = plain(store.autoReplyStats('me')).sort((x, y) => x.account_id - y.account_id);
  assert.deepEqual(stats, [{ account_id: threads, rules: 2, replied: 2 }, { account_id: ig, rules: 1, replied: 0 }]);

  // delete: the rule and its log go; not yours = no
  assert.equal(store.deleteRule('them', r1.id), false);
  assert.ok(store.deleteRule('me', r1.id));
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM auto_reply_log WHERE rule_id = ?').get(r1.id) as { n: number }).n, 0);
  assert.equal(store.deleteRule('me', r1.id), false);

  // removing the account takes its rules with it
  assert.ok(removeAccount('me', ig));
  assert.deepEqual(store.listRules('me').map(r => r.id), [r3.id]);

  // matching, pure
  assert.ok(store.commentMatches({ keywords: [] }, 'anything'));
  assert.ok(store.commentMatches({ keywords: ['link'] }, 'Send LINK pls'));
  assert.equal(store.commentMatches({ keywords: ['價格'] }, 'hello'), false);

  db.close();
  console.log('auto reply store: all passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may still hold the db file */ }
});
