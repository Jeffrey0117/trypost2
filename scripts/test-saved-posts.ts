// 收藏: reading the link out of pasted text, reading the post's page, keeping / editing / removing, own only.
// Run: npm run test:saved
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-saved-'));
process.env.THREADS_DATA_DIR = root;

async function main() {
  const { initDB, getDb } = await import('../lib/db');
  const saved = await import('../lib/saved-posts');
  initDB();

  // the link, wherever it sits in what was pasted; .net and .com, query dropped
  assert.deepEqual(saved.parsePostUrl('看這篇 https://www.threads.net/@some.one/post/DAbc-12_x?xmt=AQ 超讚'),
    { url: 'https://www.threads.com/@some.one/post/DAbc-12_x', handle: 'some.one' });
  assert.equal(saved.parsePostUrl('https://threads.com/@a/post/B')?.url, 'https://www.threads.com/@a/post/B');
  assert.equal(saved.parsePostUrl('https://www.threads.com/@someone'), null, 'a profile is not a post');
  assert.equal(saved.parsePostUrl('https://evil.example/@a/post/B'), null);

  // the page's preview tags, the way Threads writes them (encoded)
  const html = '<meta property="og:title" content="&#x5207;&#x7248; &amp; Co (&#064;cat_2026) on Threads" />'
    + '<meta property="og:description" content="&#x7b2c;&#x4e00;&#x884c;\n&quot;two&quot;" />';
  assert.deepEqual(saved.readPreview(html), { author: '切版 & Co', text: '第一行\n"two"' });
  assert.deepEqual(saved.readPreview('<html></html>'), { author: '', text: '' });

  // keep: page read once; again = same row, back on top; unreadable page = link kept, handle as author
  const reads: string[] = [];
  const read = async (url: string) => { reads.push(url); return { author: 'Cat', text: 'hello' }; };
  const first = await saved.savePost('me', 'https://www.threads.net/@cat/post/P1', read, 1000);
  assert.ok('ok' in first);
  const id1 = (first as { ok: { id: number } }).ok.id;
  assert.deepEqual({ ...(first as { ok: object }).ok }, { id: id1, url: 'https://www.threads.com/@cat/post/P1', author: 'Cat', text: 'hello', note: '', reply_draft: '', created_at: 1000 });
  const blank = await saved.savePost('me', 'https://www.threads.com/@dog/post/P2', async () => ({ author: '', text: '' }), 2000);
  assert.equal((blank as { ok: { author: string } }).ok.author, 'dog');
  await saved.savePost('me', 'https://www.threads.com/@cat/post/P1?x=1', read, 3000);
  assert.deepEqual(reads, ['https://www.threads.com/@cat/post/P1'], 'page read only the first time');
  assert.deepEqual(saved.listSaved('me').map(p => p.url.slice(-2)), ['P1', 'P2'], 'saved again goes back on top');
  assert.match((await saved.savePost('me', 'not a link', read) as { error: string }).error, /不是 Threads/);

  // someone else's list is theirs
  await saved.savePost('them', 'https://www.threads.com/@cat/post/P1', read, 4000);
  assert.equal(saved.listSaved('them').length, 1);
  assert.equal(saved.listSaved('me').length, 2);

  // note and reply draft; only own; capped
  assert.deepEqual(saved.updateSaved('me', id1, { note: 'learn this', reply: 'I disagree' }), { ok: true });
  assert.deepEqual(saved.updateSaved('me', id1, { reply: 'changed' }), { ok: true });
  const row = saved.listSaved('me').find(p => p.id === id1)!;
  assert.deepEqual([row.note, row.reply_draft], ['learn this', 'changed'], 'one field at a time leaves the other');
  assert.ok('error' in saved.updateSaved('them', id1, { note: 'x' }));
  assert.ok('error' in saved.updateSaved('me', id1, {}));
  saved.updateSaved('me', id1, { note: 'x'.repeat(5000) });
  assert.equal(saved.listSaved('me').find(p => p.id === id1)!.note.length, 2000);

  // remove: only own
  assert.equal(saved.removeSaved('them', id1), false);
  assert.equal(saved.removeSaved('me', id1), true);
  assert.deepEqual(saved.listSaved('me').map(p => p.url.slice(-2)), ['P2']);

  getDb().close();
  console.log('saved posts: all passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may still hold the db file */ }
});
