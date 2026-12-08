// 矩陣頁的資料庫動作, on a throwaway database: brands, rows from the catalog, saving, linking a PooPi account
// (and what happens when that account is removed), custom platforms, other owners, and 匯入舊表.
// Run: npm run test:matrix
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-matrix-'));
process.env.THREADS_DATA_DIR = root;
process.env.TOKEN_ENCRYPTION_KEY = 'k'.repeat(40);

async function main() {
  const { initDB, getDb } = await import('../lib/db');
  const accounts = await import('../lib/accounts');
  const m = await import('../lib/matrix');
  const { MATRIX_CATALOG } = await import('../lib/matrix-catalog');
  initDB();
  initDB(); // twice is harmless
  const far = Date.now() + 50 * 86_400_000;
  const ok = <T>(r: { ok: T } | { error: string }): T => { if ('error' in r) throw new Error(r.error); return r.ok; };
  const err = (r: { ok: unknown } | { error: string }) => ('error' in r ? r.error : '');

  // brands: none at first, names unique per owner, other owners separate
  assert.deepEqual(m.listMatrix('me'), []);
  const pipee = ok(m.addBrand('me', '  Pipee '));
  assert.match(err(m.addBrand('me', 'Pipee')), /已經有/);
  assert.match(err(m.addBrand('me', '   ')), /名字/);
  ok(m.addBrand('them', 'Pipee'));
  const list = m.listMatrix('me');
  assert.deepEqual(list.map(x => x.name), ['Pipee']);
  assert.equal(list[0].rows.length, MATRIX_CATALOG.length, 'every catalog row shows');
  assert.deepEqual(list[0].rows.find(r => r.name === 'Instagram'), {
    name: 'Instagram', link: MATRIX_CATALOG[2].link, tip: '登記品牌帳號。', custom: false, platform: 'instagram',
    status: '待確認', handle: '', url: '', account: null,
  });

  // save a typed row; bad status / not my brand / unknown platform refused
  ok(m.saveEntry('me', pipee, 'Dcard', { status: '申請中', handle: 'pipee', url: 'https://www.dcard.tw/@pipee' }));
  ok(m.saveEntry('me', pipee, 'Dcard', { handle: 'pipee2' }));
  const dcard = m.listMatrix('me')[0].rows.find(r => r.name === 'Dcard')!;
  assert.deepEqual([dcard.status, dcard.handle, dcard.url], ['申請中', 'pipee2', 'https://www.dcard.tw/@pipee'], 'a partial save keeps the rest');
  assert.match(err(m.saveEntry('me', pipee, 'Dcard', { status: 'whatever' })), /狀態/);
  assert.match(err(m.saveEntry('them', pipee, 'Dcard', { status: '略過' })), /找不到這個矩陣/);
  assert.match(err(m.saveEntry('me', pipee, 'Nope', { status: '略過' })), /找不到這個平台/);

  // link a PooPi account: shows the account, marks 已開通; wrong platform / someone else's account refused
  const ig = accounts.upsertAccount('me', { platform: 'instagram', threadsUserId: 'i1', username: 'pipee.tw', token: 't', expiresAt: far });
  const th = accounts.upsertAccount('me', { platform: 'threads', threadsUserId: 't1', username: 'pipee.tw', token: 't', expiresAt: far });
  const yt = accounts.upsertAccount('me', { platform: 'youtube', threadsUserId: 'UCabc', username: '@pipee', token: 'r', expiresAt: null });
  const theirs = accounts.upsertAccount('them', { platform: 'instagram', threadsUserId: 'i9', username: 'x', token: 't', expiresAt: far });
  assert.match(err(m.saveEntry('me', pipee, 'Instagram', { accountId: th.id })), /不能連/);
  assert.match(err(m.saveEntry('me', pipee, 'Dcard', { accountId: ig.id })), /不能連/);
  assert.match(err(m.saveEntry('me', pipee, 'Instagram', { accountId: theirs.id })), /找不到這個帳號/);
  ok(m.saveEntry('me', pipee, 'Instagram', { accountId: ig.id }));
  ok(m.saveEntry('me', pipee, 'YouTube', { accountId: yt.id }));
  const rows = () => m.listMatrix('me')[0].rows;
  const igRow = rows().find(r => r.name === 'Instagram')!;
  assert.equal(igRow.status, '已開通');
  assert.deepEqual(igRow.account, { id: ig.id, username: 'pipee.tw', display_name: '', avatar_url: '', profile_url: 'https://www.instagram.com/pipee.tw/' });
  assert.equal(rows().find(r => r.name === 'YouTube')!.account!.profile_url, 'https://www.youtube.com/channel/UCabc');

  // unlink keeps the status; removing the account in PooPi unlinks it on its own
  ok(m.saveEntry('me', pipee, 'YouTube', { accountId: null }));
  assert.deepEqual([rows().find(r => r.name === 'YouTube')!.account, rows().find(r => r.name === 'YouTube')!.status], [null, '已開通']);
  assert.ok(accounts.removeAccount('me', ig.id));
  assert.equal(rows().find(r => r.name === 'Instagram')!.account, null, 'removed account unlinks');

  // custom platforms: after the catalog, link must be http(s), no duplicates
  ok(m.addPlatform('me', pipee, 'Bluesky', 'https://bsky.app/'));
  ok(m.addPlatform('me', pipee, 'Plurk', ''));
  assert.match(err(m.addPlatform('me', pipee, 'Bluesky', '')), /已經有/);
  assert.match(err(m.addPlatform('me', pipee, 'GitHub', '')), /已經有/);
  assert.match(err(m.addPlatform('me', pipee, 'X', 'javascript:alert(1)')), /https/);
  assert.match(err(m.addPlatform('them', pipee, 'X', '')), /找不到這個矩陣/);
  assert.deepEqual(rows().slice(-2).map(r => [r.name, r.link, r.custom]), [['Bluesky', 'https://bsky.app/', true], ['Plurk', '', true]]);
  ok(m.saveEntry('me', pipee, 'Plurk', { status: '略過' }));

  // 匯入舊表: merge by brand name and row name, map old words, skip untouched catalog rows, keep links
  ok(m.saveEntry('me', pipee, 'Threads', { accountId: th.id }));
  assert.match(err(m.importLegacy('me', { version: 2, brands: [] })), /不是可匯入/);
  assert.match(err(m.importLegacy('me', null)), /不是可匯入/);
  const written = ok(m.importLegacy('me', { version: 1, index: 0, brands: [
    { name: 'Pipee', rows: [
      { name: 'Threads', status: '可發文', handle: 'old', url: '' },
      { name: 'GitHub', status: '待確認', handle: '', url: '' },
      { name: 'Medium', status: '準備中', handle: 'jeff', url: 'https://medium.com/@jeff' },
      { name: 'Mastodon', link: 'https://joinmastodon.org/', status: '不適用', handle: '', url: '' },
    ] },
    { name: '切版職人', rows: [{ name: 'Dcard', status: '已開通', handle: 'qieban', url: '' }] },
  ] }));
  assert.equal(written, 4, 'GitHub untouched: not stored');
  const after = m.listMatrix('me');
  assert.deepEqual(after.map(x => x.name), ['Pipee', '切版職人']);
  const r = (brand: number, name: string) => after[brand].rows.find(x => x.name === name)!;
  assert.deepEqual([r(0, 'Threads').status, r(0, 'Threads').handle, r(0, 'Threads').account?.id], ['已開通', 'old', th.id], 'link kept');
  assert.deepEqual([r(0, 'Medium').status, r(0, 'Medium').handle], ['申請中', 'jeff']);
  assert.deepEqual([r(0, 'Mastodon').status, r(0, 'Mastodon').link, r(0, 'Mastodon').custom], ['略過', 'https://joinmastodon.org/', true]);
  assert.equal(r(0, 'Dcard').handle, 'pipee2', 'other rows untouched');
  assert.deepEqual([r(1, 'Dcard').status, r(1, 'Dcard').handle], ['已開通', 'qieban']);
  assert.deepEqual(m.listMatrix('them').map(x => x.name), ['Pipee'], 'other owner untouched');

  getDb().close();
  console.log('matrix: all passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may still hold the db file */ }
});
