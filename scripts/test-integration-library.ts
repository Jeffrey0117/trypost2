// 內容庫 through the owner's key: 發文形式 can be read and added, a post goes in as a draft on hold and never into the queue.
// Calls the real routes on a throwaway database. Run: npm run test:integration
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import sharp from 'sharp';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-integration-'));
const KEY = 'k'.repeat(40);
Object.assign(process.env, { THREADS_DATA_DIR: root, INTEGRATION_KEY: KEY, INTEGRATION_OWNER: 'me' });

type Init = { method?: string; body?: BodyInit; key?: string };
const call = (url: string, { method = 'GET', body, key = KEY }: Init = {}) =>
  new NextRequest(`http://localhost${url}`, { method, body, headers: key ? { authorization: `Bearer ${key}` } : {} });
const form = (fields: Record<string, string | string[] | Blob>) => {
  const f = new FormData();
  Object.entries(fields).forEach(([k, v]) => (Array.isArray(v) ? v : [v]).forEach(x => f.append(k, x)));
  return f;
};

async function main() {
  const { initDB, getDb } = await import('../lib/db');
  const lib = await import('../lib/library');
  const refill = await import('../lib/library-refill');
  const forms = await import('../app/api/integration/library/forms/route');
  const drafts = await import('../app/api/integration/library/route');
  initDB();
  const db = getDb();
  const add = (owner: string, platform: string, name: string) => Number(db.prepare(
    "INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, created_at, updated_at, queue_gap) VALUES (?, ?, ?, ?, 'x', 1, 1, 60)").run(owner, platform, name + platform, name).lastInsertRowid);
  const th = add('me', 'threads', 'box');
  add('them', 'threads', 'other');

  // no key, wrong key: nothing
  for (const key of ['', 'x'.repeat(40)]) {
    assert.equal((await forms.GET(call('/', { key }))).status, 401);
    assert.equal((await forms.POST(call('/', { key, method: 'POST', body: '{"name":"偷加"}' }))).status, 401);
    assert.equal((await drafts.POST(call('/', { key, method: 'POST', body: form({ account: 'box', caption: '偷存' }) }))).status, 401);
  }
  // the key adds; it does not change or delete
  for (const route of [forms, drafts]) for (const verb of ['PUT', 'PATCH', 'DELETE']) assert.ok(!(verb in route), verb);

  type Forms = { forms: { name: string; note: string }[] };
  const names = async () => (await (await forms.GET(call('/'))).json() as Forms).forms.map(f => f.name);
  const start = await names();
  assert.ok(start.length >= 3 && !start.includes('網頁開發'), 'only 發文形式, not the topics');
  const post = (body: unknown) => forms.POST(call('/', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));
  assert.equal((await post({ name: '懶人包', note: '編號列出' })).status, 200);
  assert.deepEqual((await names()).slice(-1), ['懶人包']);
  assert.equal((await post({ name: '懶人包' })).status, 400, 'twice');
  assert.equal((await post({ note: '沒名字' })).status, 400);
  assert.equal((await post('不是 json')).status, 400);
  assert.equal((await post({ kind: 'topic', name: '混進主題' })).status, 200, 'kind is not read');
  assert.ok((await names()).includes('混進主題'));

  // a draft: with its picture and replies, on hold, whatever the caller says
  const png = await sharp({ create: { width: 40, height: 50, channels: 3, background: '#fff' } }).png().toBuffer();
  const draft = (fields: Record<string, string | string[] | Blob>) => drafts.POST(call('/', { method: 'POST', body: form(fields) }));
  const saved = await draft({ account: '@Box', caption: '先存著', reply: ['第一則', '第二則'], file: new Blob([new Uint8Array(png)], { type: 'image/png' }), topic: '偷加主題', status: 'ready', when: 'now' });
  assert.deepEqual([saved.status, await saved.json()], [200, { success: true, added: 1, skipped: 0 }]);
  const row = lib.listItems('me', { q: '先存著' }).rows[0];
  assert.deepEqual([row.state, row.problem, row.replies, row.media.length, row.topic], ['hold', '', ['第一則', '第二則'], 1, '']);
  assert.deepEqual(await (await draft({ account: 'box', caption: '先存著', reply: ['第一則', '第二則'] })).json(), { success: true, added: 0, skipped: 1 }, 'twice');

  // 自動補貨 on: the draft stays, a 可發 one goes
  lib.importItems('me', th, [{ text: '可以發的' }]);
  refill.setRefill('me', th, { enabled: true, perDay: 5 });
  const queued = db.prepare("SELECT text FROM scheduled_posts WHERE status = 'scheduled'").all() as { text: string }[];
  assert.deepEqual(queued.map(q => q.text), ['可以發的']);
  assert.equal(lib.listItems('me', { q: '先存著' }).rows[0].state, 'hold');

  assert.equal((await draft({ account: 'other', caption: '別人的帳號' })).status, 404);
  assert.equal((await draft({ account: 'box', caption: '  ' })).status, 400);
  assert.equal((await draft({ account: 'box', caption: '長'.repeat(501) })).status, 400, 'fixing it later would make it 可發 by itself');
  assert.equal((await draft({ account: 'box', caption: '壞圖', file: new Blob(['not a picture'], { type: 'image/png' }) })).status, 400);
  assert.equal((await drafts.POST(call('/', { method: 'POST', body: '{}' }))).status, 400);
  const picture = () => new Blob([new Uint8Array(png)], { type: 'image/png' });
  assert.equal((await draft({ account: 'box', platform: 'Instagram', caption: '平台打錯' })).status, 400, 'never the other platform instead');
  assert.equal((await draft({ account: 'box', caption: picture() })).status, 400, 'a file is not words');
  assert.equal((await draft({ account: 'box', caption: '留言是檔案', reply: picture() })).status, 400);
  assert.equal(lib.listItems('me', {}).total, 2, 'refused ones left nothing');
  // a refused or repeated post does not leave its pictures behind
  assert.equal((await draft({ account: 'box', caption: '先存著', reply: ['第一則', '第二則'], file: picture() })).status, 200);
  assert.equal((await draft({ account: 'box', caption: '長'.repeat(501), file: picture() })).status, 400);
  assert.equal((await draft({ account: 'box', caption: '第二張壞', file: [picture(), new Blob(['x'])] as unknown as Blob })).status, 400);
  assert.equal((db.prepare('SELECT COUNT(*) n FROM media').get() as { n: number }).n, 1);
  assert.equal(fs.readdirSync(path.join(root, 'media')).length, 1);
  db.close();
  console.log('integration library: all passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may still hold the db file */ }
});
