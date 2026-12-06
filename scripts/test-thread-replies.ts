// 串文 on a throwaway database with Meta faked: replies go out one under the other, stop at the first failure,
// IG accounts get none, and the input rules hold. Run: npm run test:thread
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-thread-'));
process.env.THREADS_DATA_DIR = root;
process.env.TOKEN_ENCRYPTION_KEY = 'test-key-test-key-test-key-12345';
process.env.PUBLISH_POLL_MS = '1';

interface Call { path: string; params: URLSearchParams }
const calls: Call[] = [];
let failOnReplyText = '';
let nextId = 100;
// containers Threads is still processing (a link preview): first status read says IN_PROGRESS
const processing = new Set<string>();
const publishedBeforeReady: string[] = [];

// Fake Graph API: creating a container returns an id, publishing it returns a post id, permalink reads succeed.
globalThis.fetch = (async (input: string | URL) => {
  const url = new URL(String(input));
  calls.push({ path: url.pathname, params: url.searchParams });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.pathname.endsWith('/threads')) {
    if (failOnReplyText && url.searchParams.get('text') === failOnReplyText) return json({ error: { message: 'rate limited' } }, 400);
    const id = `c${nextId++}`;
    if ((url.searchParams.get('text') ?? '').includes('http')) processing.add(id);
    return json({ id });
  }
  if (url.pathname.endsWith('/threads_publish')) {
    const id = url.searchParams.get('creation_id') ?? '';
    if (processing.has(id)) publishedBeforeReady.push(id);
    return json({ id: `p${id}` });
  }
  const container = url.pathname.split('/').pop() ?? '';
  if (url.searchParams.get('fields')?.includes('status')) {
    if (processing.has(container)) { processing.delete(container); return json({ status: 'IN_PROGRESS' }); }
    return json({ status: 'FINISHED' });
  }
  return json({ permalink: 'https://threads.net/x' });
}) as typeof fetch;

async function main() {
  const { validateReplies, parseReplies } = await import('../lib/post-replies');
  assert.deepEqual(validateReplies(['  a ', '', '   ', 'b']), ['a', 'b'], 'blank boxes dropped, trimmed');
  assert.deepEqual(validateReplies(undefined), []);
  assert.ok('error' in (validateReplies(Array(11).fill('x')) as object), 'at most 10');
  assert.ok('error' in (validateReplies(['x'.repeat(501)]) as object), 'at most 500 chars each');
  assert.ok('error' in (validateReplies('nope') as object));
  assert.deepEqual(parseReplies('not json'), []);

  const { initDB, getDb } = await import('../lib/db');
  const { encrypt } = await import('../lib/threads-api');
  const { publishThreadsChain } = await import('../lib/meta-publish');
  initDB();
  const db = getDb();
  const now = Date.now();
  const add = db.prepare('INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  add.run('me', 'threads', 'u1', 'th', encrypt('tok'), now, now);
  add.run('me', 'instagram', 'u2', 'ig', encrypt('tok'), now, now);

  // each one is a reply to the one before: root → p(c100) → p(c101)
  assert.equal(await publishThreadsChain(1, 'root', ['one', 'two', 'three'], 0), null);
  const created = calls.filter(c => c.path.endsWith('/threads'));
  assert.deepEqual(created.map(c => [c.params.get('text'), c.params.get('reply_to_id')]), [['one', 'root'], ['two', 'pc100'], ['three', 'pc101']]);

  // stops at the first failure and says which one
  calls.length = 0;
  failOnReplyText = 'two';
  const problem = await publishThreadsChain(1, 'root', ['one', 'two', 'three'], 0);
  assert.match(problem ?? '', /第 2 則留言沒發出去/);
  assert.equal(calls.filter(c => c.path.endsWith('/threads')).length, 2, 'the third is not tried');

  // a comment with a link: wait for Threads to finish the preview before publishing it
  calls.length = 0;
  failOnReplyText = '';
  assert.equal(await publishThreadsChain(1, 'root', ['報名 https://example.com/e/1'], 0), null);
  assert.deepEqual(publishedBeforeReady, [], 'never published while Threads was still processing');

  // Instagram: nothing is sent
  calls.length = 0;
  assert.equal(await publishThreadsChain(2, 'root', ['one'], 0), null);
  assert.equal(calls.length, 0);

  db.close();
  console.log('ok thread replies');
}
main()
  .catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; })
  .finally(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* db still open after a failure */ } });
