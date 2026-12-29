// 內容庫的留言: links leave the words and go into the first reply (Threads), and replies travel with a post
// import → library → queue → back again. Run: npm run test:replies
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LINK_LEAD, linksToReply } from '../lib/post-replies';
import { draftProblem, parseLibraryMd } from '../lib/library-parse';
import { CHECKS } from '../lib/library-checks';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-replies-'));
process.env.THREADS_DATA_DIR = root;
const ok = <T>(r: { ok: T } | { error: string }): T => { if ('error' in r) throw new Error(r.error); return r.ok; };
const err = (r: { ok: unknown } | { error: string }) => ('error' in r ? r.error : '');
const URL1 = 'https://github.com/niklasvh/html2canvas', URL2 = 'https://swiperjs.com';

function moving() {
  assert.deepEqual(linksToReply(`截圖用這個。\n\n${URL1}`), { text: '截圖用這個。', replies: [`${LINK_LEAD}\n${URL1}`] });
  assert.deepEqual(linksToReply('沒有網址'), { text: '沒有網址', replies: [] });
  assert.deepEqual(linksToReply(`上面\n\n${URL1}\n\n下面`), { text: '上面\n\n下面', replies: [`${LINK_LEAD}\n${URL1}`] }, 'from the middle too, without a hole');
  assert.deepEqual(linksToReply(`兩個都行。\r\n\r\n${URL1}\r\n${URL2}`).replies, [`${LINK_LEAD}\n${URL1}\n${URL2}`]);
  // its own words go along
  assert.deepEqual(linksToReply(`截圖用這個。\n\n專案在這：\n${URL1}`), { text: '截圖用這個。', replies: [`專案在這：\n${URL1}`] });
  assert.deepEqual(linksToReply(`截圖用這個。\n\n官網：${URL1}`), { text: '截圖用這個。', replies: [`官網：${URL1}`] });
  // a sentence that is already there gets the link; a link that is already there is not repeated
  assert.deepEqual(linksToReply(`截圖。\n${URL1}`, ['先收藏']), { text: '截圖。', replies: [`先收藏\n${URL1}`] });
  assert.deepEqual(linksToReply(`截圖。\n${URL1}`, [`先收藏\n${URL1}`]), { text: '截圖。', replies: [`先收藏\n${URL1}`] });
  assert.deepEqual(linksToReply(`截圖。\n${URL1}`, [`長的在這\n${URL1}/docs`]).replies, [`長的在這\n${URL1}/docs\n${URL1}`], 'a longer address is another address');
  assert.deepEqual(linksToReply(`好用。\n免費版下載：\n${URL1}`, [`官網\n${URL1}`]).replies, [`官網\n${URL1}\n免費版下載：\n${URL1}`], 'the words with a link are never lost');
  // links inside a sentence or code are part of the words
  for (const same of [`fetch('${URL1}')`, `${URL1} 這個很好用`, `去 ${URL1} 看`]) assert.deepEqual(linksToReply(same), { text: same, replies: [] });
  // nothing would be left, or it does not fit: as it was
  assert.deepEqual(linksToReply(URL1), { text: URL1, replies: [] });
  const long = `字\nhttps://a.tw/${'x'.repeat(500)}`;
  assert.deepEqual(linksToReply(long), { text: long, replies: [] });
  assert.deepEqual(linksToReply(`字\n${URL1}`, ['滿'.repeat(490)]).replies, ['滿'.repeat(490), `${LINK_LEAD}\n${URL1}`]);
  const given = [`先收藏`];
  linksToReply(`截圖。\n${URL1}`, given);
  assert.deepEqual(given, ['先收藏'], 'never changes what it was given');
  // twice = once
  const once = linksToReply(`截圖。\n\n${URL1}`);
  assert.deepEqual(linksToReply(once.text, once.replies), once);

  const [a, b] = parseLibraryMd(`## POST-1\ntopic: CSS\nreply: 專案在這 ${URL1}\n\n正文\n\n## POST-2\n\n正文二`);
  assert.deepEqual([a.replies, a.text, a.issues, b.replies], [[`專案在這\n${URL1}`], '正文', [], []]);
}

/** library_items as it was before this feature, with one post in it. */
function oldDatabase() {
  const db = new DatabaseSync(path.join(root, 'app.db'));
  db.exec(`CREATE TABLE library_items (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, account_id INTEGER, code TEXT NOT NULL DEFAULT '', text TEXT NOT NULL,
    text_key TEXT NOT NULL, media TEXT NOT NULL DEFAULT '[]', topic TEXT NOT NULL DEFAULT '', strategies TEXT NOT NULL DEFAULT '[]', series TEXT NOT NULL DEFAULT '', series_number INTEGER,
    emotion TEXT NOT NULL DEFAULT '', content_type TEXT NOT NULL DEFAULT 'evergreen', source TEXT NOT NULL DEFAULT '', verified_at TEXT NOT NULL DEFAULT '', expires_at TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ready', problem TEXT NOT NULL DEFAULT '', post_id INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, material_id INTEGER,
    origin TEXT NOT NULL DEFAULT 'import', angle TEXT NOT NULL DEFAULT '', checks TEXT NOT NULL DEFAULT '')`);
  db.prepare("INSERT INTO library_items (owner_id, text, text_key, created_at, updated_at) VALUES ('me', ?, 'later', 1, 1)").run(`舊的\n${URL2}`);
  db.close();
}

async function database() {
  oldDatabase();
  const { initDB, getDb, DATA_DIR } = await import('../lib/db');
  assert.equal(DATA_DIR, root, 'never the real database');
  const lib = await import('../lib/library');
  const refill = await import('../lib/library-refill');
  const posts = await import('../lib/manual-posts');
  const mats = await import('../lib/materials');
  const ai = await import('../lib/library-ai');
  initDB();
  const db = getDb();
  const add = (platform: string) => Number(db.prepare(
    "INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, created_at, updated_at, queue_gap) VALUES ('me', ?, ?, 'a', 'x', 1, 1, 60)").run(platform, `u${platform}`).lastInsertRowid);
  const th = add('threads'), ig = add('instagram');
  // a database from before this feature gets the column, and its posts have no replies
  db.prepare('UPDATE library_items SET account_id = ?, text_key = ?').run(th, lib.textKey(`舊的\n${URL2}`));
  const find = (q: string, account = th) => lib.listItems('me', { q, accountId: account }).rows[0];
  assert.deepEqual([find('舊的').replies, find('舊的').text], [[], `舊的\n${URL2}`], 'what is already there stays as it was');
  assert.deepEqual(ok(lib.importItems('me', th, [{ text: `舊的\n${URL2}` }])), { added: 0, skipped: 1, held: 0 }, 'the old file again: still the same post');

  // import
  const file = [{ text: `截圖工具\n\n${URL1}` }, { text: '自己寫留言', replies: ['一', '二'] }];
  assert.equal(ok(lib.importItems('me', th, file)).added, 2);
  assert.equal(ok(lib.importItems('me', th, file)).skipped, 2, 'the same file twice');
  assert.deepEqual([find('截圖工具').text, find('截圖工具').replies], ['截圖工具', [`${LINK_LEAD}\n${URL1}`]]);
  const pair = [{ text: `今天推薦的工具\n${URL1}` }, { text: `今天推薦的工具\n${URL2}` }];
  assert.deepEqual(ok(lib.importItems('me', th, pair)), { added: 2, skipped: 0, held: 0 }, 'the same words with another link are another post');
  assert.equal(ok(lib.importItems('me', th, pair)).skipped, 2);
  const known = lib.findDuplicates('me', [...pair, { text: '今天推薦的工具\nhttps://example.com' }]);
  assert.equal(known.size, 2, 'the import preview says the same');
  const [one, two] = lib.listItems('me', { q: '今天推薦' }).rows;
  ok(lib.updateItems('me', [one.id], { status: 'hold' }));
  assert.equal(ok(lib.importItems('me', th, pair)).skipped, 2, 'also after an edit');
  assert.equal(lib.deleteItems('me', [one.id, two.id]), 2);
  assert.equal(find('html2canvas')?.text, '截圖工具', 'search looks in the replies too');
  assert.deepEqual(ok(lib.importItems('me', th, [{ text: '留言太長', replies: ['長'.repeat(501)] }, { text: '同一批的' }])), { added: 2, skipped: 0, held: 1 }, 'a reply that is too long holds its own post, not the batch');
  assert.match(find('留言太長').problem, /500/);
  assert.match(draftProblem({ text: 'x', replies: ['長'.repeat(501)], media: [], missing: '', verifiedAt: '', expiresAt: '' }), /500/, 'the preview says so first');
  assert.match(draftProblem({ text: 'x', replies: ['有'], media: ['a'], missing: '', verifiedAt: '', expiresAt: '' }, 'instagram'), /Threads/);
  // the link given as reply: against a post in the queue, in the import and in the preview
  posts.createScheduledPost('me', th, '同一句話', Date.now() + 9e8, [], 'post', false, [`看\n${URL1}`]);
  assert.deepEqual(ok(lib.importItems('me', th, [{ text: '同一句話', replies: [`看\n${URL1}`] }, { text: '同一句話', replies: [`看\n${URL2}`] }, { text: '同一句話' }])), { added: 1, skipped: 2, held: 0 });
  assert.deepEqual([...lib.findDuplicates('me', [{ text: '同一句話', replies: [`看\n${URL1}`] }, { text: '同一句話', replies: ['看\nhttps://example.com'] }]).keys()], [lib.postKey('同一句話', [URL1])]);
  ok(lib.importItems('me', ig, [{ text: `IG 的\n${URL1}` }]));
  assert.deepEqual([find('IG 的', ig).text, find('IG 的', ig).replies], [`IG 的\n${URL1}`, []], 'IG has no replies: untouched');

  // edit; IG cannot send them
  const own = find('自己寫留言').id;
  ok(lib.updateItems('me', [own], { replies: ['改過', ' ', '第二則'] }));
  assert.deepEqual(find('自己寫留言').replies, ['改過', '第二則']);
  assert.match(err(lib.updateItems('me', [own], { replies: 'x' })), /留言/);
  assert.match(err(lib.updateItems('me', [own], { replies: ['長'.repeat(501)] })), /500/);
  assert.match(ok(lib.updateItems('me', [own], { accountId: ig, media: [] })).problem, /.+/);
  ok(lib.updateItems('me', [own], { accountId: th }));
  assert.equal(find('自己寫留言').state, 'ready');

  // into the queue with its replies, and back with them as they are there
  assert.ok(ok(refill.setRefill('me', th, { enabled: true, perDay: 15 })).added >= 2);
  ok(refill.setRefill('me', th, { enabled: false }));
  const post = (id: number) => db.prepare('SELECT p.id, p.replies, p.text, p.scheduled_at FROM library_items i JOIN scheduled_posts p ON p.id = i.post_id WHERE i.id = ?').get(id) as { id: number; replies: string; text: string; scheduled_at: number };
  assert.deepEqual(JSON.parse(post(own).replies), ['改過', '第二則']);
  assert.equal(ok(lib.updateItems('me', [own], { replies: [] })).blocked, 1, 'queued: the queue has them');
  posts.updateScheduledPost('me', post(own).id, post(own).text, post(own).scheduled_at, ['佇列裡改的']);
  assert.deepEqual(find('自己寫留言').replies, ['佇列裡改的'], 'shown as they will go out');
  assert.equal(lib.recallItems('me', [own]), 1);
  assert.deepEqual(find('自己寫留言').replies, ['佇列裡改的']);
  const shot = find('截圖工具').id;
  posts.updateScheduledPost('me', post(shot).id, post(shot).text, post(shot).scheduled_at, []);
  posts.cancelScheduledPost('me', post(shot).id);
  ok(lib.updateItems('me', [shot], { status: 'hold' }));
  assert.deepEqual(find('截圖工具').replies, [], '已撤下 → 暫停: the reply removed there stays removed');

  // AI: its reply is kept; a link it still left in the words is moved; IG gets one text
  const mat = ok(mats.addMaterial('me', { kind: 'github', title: 'html2canvas', url: URL1, notes: '把網頁元素變成圖片' }));
  const opts = { count: 3, accountId: th, topic: '', series: '', strategies: [], direction: '' };
  const prompts: string[] = [];
  const answer = JSON.stringify({ posts: [
    { angle: '推薦', text: '想做網頁截圖，先不要叫 AI 從頭寫一套。', reply: `範例都在 README：\n${URL1}` },
    { angle: '沒照做', text: `社群卡片可以用網頁畫，畫完直接轉成圖。\n\n${URL1}` },
    { angle: '沒網址', text: '有些 CSS 它不支援，做之前先拿最複雜的那張卡片試一次。', reply: '' },
  ] });
  const checked = JSON.stringify({ posts: Array.from({ length: 3 }, () => ({ checks: CHECKS.map(() => ({ ok: true, note: '' })) })) });
  const fake = async (p: string) => { prompts.push(p); return prompts.length % 2 ? answer : checked; };
  await ok(ai.startWriting('me', mat, opts, fake));
  const by = (angle: string, account = th) => lib.listItems('me', { materialId: mat, accountId: account }).rows.find(r => r.angle === angle)!;
  assert.deepEqual(by('推薦').replies, [`範例都在 README：\n${URL1}`]);
  assert.deepEqual([by('沒照做').text, by('沒照做').replies], ['社群卡片可以用網頁畫，畫完直接轉成圖。', [`${LINK_LEAD}\n${URL1}`]]);
  assert.deepEqual(by('沒網址').replies, []);
  assert.match(prompts[0], /"reply"/);
  assert.match(prompts[1], /範例都在 README/, 'the check run reads the replies too');
  await ok(ai.startWriting('me', mat, { ...opts, accountId: ig }, fake));
  assert.doesNotMatch(prompts[2], /"reply"/);
  assert.deepEqual([by('推薦', ig).text, by('推薦', ig).replies], [`想做網頁截圖，先不要叫 AI 從頭寫一套。\n\n範例都在 README：\n${URL1}`, []], 'nothing lost');
  db.close();
}

async function main() {
  moving();
  await database();
  console.log('library replies: all passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may still hold the db file */ }
});
