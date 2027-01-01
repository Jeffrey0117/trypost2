// 海巡: words kept ready to copy, per account; own only; the owner's key may add, never change or delete.
// Run: npm run test:snippets
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-snippets-'));
const KEY = 'k'.repeat(40);
Object.assign(process.env, { THREADS_DATA_DIR: root, INTEGRATION_KEY: KEY, INTEGRATION_OWNER: 'me' });
const call = (method: string, body?: unknown, key = KEY) => new NextRequest('http://localhost/', {
  method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), headers: key ? { authorization: `Bearer ${key}` } : {},
});

async function main() {
  const { initDB, getDb } = await import('../lib/db');
  const s = await import('../lib/snippets');
  const route = await import('../app/api/integration/snippets/route');
  initDB();
  initDB(); // twice: the table is made once
  const add = (owner: string, platform: string, name: string) => Number(getDb().prepare(
    "INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, created_at, updated_at) VALUES (?, ?, ?, ?, 'x', 1, 1)").run(owner, platform, name + platform, name).lastInsertRowid);
  const box = add('me', 'threads', 'box');
  const ig = add('me', 'instagram', 'box');
  const other = add('them', 'threads', 'other');
  const idOf = (r: unknown) => (r as { ok: { id: number } }).ok.id;

  // kept in the order added; the same words on one account only once
  const a = idOf(s.addSnippet('me', box, ' 問國文 ', ' 這個可以刷\nhttps://allbox.cc '));
  const b = idOf(s.addSnippet('me', box, '', '偷偷說'));
  assert.deepEqual(s.listSnippets('me').map(({ id, account_id, topic, text, copies, copied_at }) => ({ id, account_id, topic, text, copies, copied_at })), [
    { id: a, account_id: box, topic: '問國文', text: '這個可以刷\nhttps://allbox.cc', copies: 0, copied_at: null },
    { id: b, account_id: box, topic: '', text: '偷偷說', copies: 0, copied_at: null },
  ]);
  assert.ok('error' in s.addSnippet('me', box, '別的', '偷偷說'), 'same words twice');
  assert.ok('error' in s.addSnippet('me', box, 'x', '  '), 'empty');
  assert.ok('error' in s.addSnippet('me', box, 'x', '字'.repeat(501)), 'longer than a Threads comment');
  assert.ok('error' in s.addSnippet('me', box, '字'.repeat(31), 'ok'), 'topic too long');
  assert.ok('error' in s.addSnippet('me', other, 'x', '別人的帳號'));
  assert.ok('error' in s.addSnippet('me', ig, 'x', 'IG'), 'Threads only');

  // copied: counted, with the time
  assert.ok(s.markCopied('me', a, 5000) && s.markCopied('me', a, 6000));
  assert.deepEqual(s.listSnippets('me').map(x => [x.copies, x.copied_at]), [[2, 6000], [0, null]]);

  // change, and not into words already there
  assert.ok('ok' in s.updateSnippet('me', b, '自己發', '偷偷說 2'));
  assert.ok('ok' in s.updateSnippet('me', b, '自己發的', '偷偷說 2'), 'only the topic');
  assert.ok('error' in s.updateSnippet('me', b, '自己發', '這個可以刷\nhttps://allbox.cc'));
  assert.ok('error' in s.updateSnippet('me', 999, 'x', 'y'));

  // somebody else sees and touches nothing
  assert.deepEqual(s.listSnippets('them'), []);
  assert.ok('error' in s.updateSnippet('them', a, 'x', 'y') && !s.markCopied('them', a) && !s.removeSnippet('them', a));
  assert.equal(s.listSnippets('me').length, 2);

  // the key: adds many at once, skips what is there, all or nothing when one is wrong
  assert.equal((await route.GET(call('GET', undefined, ''))).status, 401);
  assert.equal((await route.POST(call('POST', {}, 'x'.repeat(40)))).status, 401);
  for (const verb of ['PUT', 'PATCH', 'DELETE']) assert.ok(!(verb in route), verb);
  const items = [{ topic: '問英文', text: 'A' }, { topic: '問英文', text: '偷偷說 2' }, { topic: '問英文', text: 'A' }];
  const sent = await route.POST(call('POST', { account: '@Box', items }));
  assert.equal(sent.status, 200);
  const { added, skipped } = await sent.json();
  assert.deepEqual({ added, skipped }, { added: 1, skipped: 2 });
  assert.equal((await route.POST(call('POST', { account: 'box', items: [{ text: 'B' }, { text: '' }] }))).status, 400);
  assert.ok(!s.listSnippets('me').some(x => x.text === 'B'), 'nothing from a batch with a bad line');
  assert.equal((await route.POST(call('POST', { account: 'nobody', items }))).status, 404);
  for (const bad of ['not json', { account: 'box' }, { account: 'box', items: [] }, { account: 'box', items: [null] }]) assert.equal((await route.POST(call('POST', bad))).status, 400);
  assert.equal((await (await route.GET(call('GET'))).json()).snippets.length, 3);

  // gone by hand, and gone with the account
  assert.ok(s.removeSnippet('me', a));
  getDb().prepare('DELETE FROM threads_accounts WHERE id = ?').run(box);
  assert.deepEqual(s.listSnippets('me'), []);
  console.log('snippets ok');
}
void main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
