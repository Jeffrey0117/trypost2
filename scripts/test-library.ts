// 內容庫: the import formats, picking the next post, the daily cap, and the whole path on a throwaway database
// (import → refill → recall → failures stop it). Run: npm run test:library
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectFormat, draftProblem, normalizeText, parseLibraryMd, parsePlainMd } from '../lib/library-parse';
import { notNow, pickNext, seriesHeads, type Candidate } from '../lib/library-pick';
import { dayStart, layoutCapped } from '../lib/queue-cap';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-library-'));
process.env.THREADS_DATA_DIR = root;
const HOUR = 3600_000, DAY = 24 * HOUR;
const at = (s: string) => Date.parse(`${s}+08:00`);
const ok = <T>(r: { ok: T } | { error: string }): T => { if ('error' in r) throw new Error(r.error); return r.ok; };
const err = (r: { ok: unknown } | { error: string }) => ('error' in r ? r.error : '');

const MD = `## POST-0001

topic: CSS
series: CSS 神招系列
series_number: 1
strategies: 系列識別, 技術教學、降低門檻
emotion: 驚喜
content_type: evergreen
image: none

【CSS 神招系列 #001】

一行。
source: 這行是正文

---

## POST-0002
topic: GitHub
content_type: timely
verified: 2026/12/20
expires: 2026-02-30
hook: 沒有這欄
source: https://github.com/niklasvh/html2canvas
image: images/a.png, images/b.png

【GitHub 挖寶系列 #012】
https://github.com/x

## POST-0003

https://gitbook.tw/ 沒有欄位的一篇
`;

function parsing() {
  assert.equal(detectFormat(MD), 'library');
  assert.equal(detectFormat('# 2026-12-24\n## 07:00\nhi'), 'timed');
  assert.equal(detectFormat('一篇\n---\n兩篇'), 'plain');
  const [one, two, three] = parseLibraryMd('\uFEFF' + MD.replace(/\n/g, '\r\n'));
  assert.deepEqual(one, {
    code: 'POST-0001', text: '【CSS 神招系列 #001】\n\n一行。\nsource: 這行是正文', topic: 'CSS', strategies: ['系列識別', '技術教學', '降低門檻'],
    series: 'CSS 神招系列', seriesNumber: 1, emotion: '驚喜', contentType: 'evergreen', source: '', verifiedAt: '', expiresAt: '', images: [], replies: [], issues: [],
  }, 'tags stay out of the text, the --- between posts too');
  assert.deepEqual([two.contentType, two.verifiedAt, two.expiresAt, two.series, two.seriesNumber], ['timely', '2026-12-20', '2026-02-30', 'GitHub 挖寶系列', 12], 'series read from 【】');
  assert.deepEqual(two.images, ['images/a.png', 'images/b.png']);
  assert.equal(two.source, 'https://github.com/niklasvh/html2canvas');
  assert.equal(two.issues.length, 1, 'an unknown field');
  assert.match(draftProblem({ ...two, media: ['x'], missing: '' }), /到期日/, 'a day that does not exist is a problem, not 沒有到期日');
  assert.equal(three.text, 'https://gitbook.tw/ 沒有欄位的一篇');
  assert.deepEqual(parsePlainMd('第一篇\n第二行\n\n---\n\n---\n第二篇').map(p => p.text), ['第一篇\n第二行', '第二篇']);
  assert.equal(normalizeText('太爽了啦！ 😂 ＣＳＳ'), normalizeText('太爽了啦css'));
}

const cand = (id: number, x: Partial<Candidate> = {}): Candidate => ({ id, topic: '', strategies: [], series: '', seriesNumber: null, contentType: 'evergreen', verifiedAt: '', expiresAt: '', hasImage: false, ...x });

function picking() {
  const T = at('2026-12-24T12:00');
  // 6 A, 3 B, 1 C written in blocks: never two of a topic in a row while there is another choice
  let left = [...'AAAAAABBBC'].map((topic, n) => cand(n + 1, { topic }));
  const order: string[] = [];
  let recent: Candidate[] = [];
  while (left.length) {
    const c = pickNext(left, recent, T, new Map())!;
    order.push(c.topic);
    recent = [c, ...recent];
    left = left.filter(x => x.id !== c.id);
  }
  assert.ok(!/BB|CC/.test(order.join('')) && (order.join('').match(/AA/g) ?? []).length <= 1, order.join(''));
  const shared = pickNext([cand(1, { topic: 'X', strategies: ['s'] }), cand(2, { topic: 'Y' })], [cand(9, { topic: 'Z', strategies: ['s'] })], T, new Map());
  assert.equal(shared!.id, 2, 'a different strategy goes first');
  // a series goes by number, even when #1 is on hold (then the others wait)
  const s = [cand(1, { series: 'S', seriesNumber: 2 }), cand(2, { series: 'S', seriesNumber: 1 })];
  assert.equal(pickNext(s, [], T, seriesHeads(s))!.id, 2);
  assert.equal(pickNext([s[0]], [], T, seriesHeads(s)), null);
  // 時效文
  const timely = { contentType: 'timely' as const, verifiedAt: '', expiresAt: '' };
  assert.match(notNow(timely, T), /還沒查證/);
  assert.equal(notNow({ ...timely, verifiedAt: '2026-12-01' }, T), '');
  assert.match(notNow({ ...timely, verifiedAt: '2026-11-01' }, T), /30 天/);
  assert.equal(notNow({ ...timely, verifiedAt: '2026-11-01', expiresAt: '2026-12-24' }, T), '', 'its last day still counts');
  assert.match(notNow({ ...cand(1), expiresAt: '2026-12-23' }, T), /過期/);
}

function capping() {
  const gap = { slots: [], gap: 60, quietStart: 60, quietEnd: 480 };
  const start = at('2026-12-24T09:00');
  const times = layoutCapped({ rule: gap, cap: 3, taken: [at('2026-12-24T10:30')] }, 5, start);
  // 09:00; 10:00 is too near the fixed 10:30 → 11:30; that is 3 with the fixed one; the next day starts at 00:00, then after the quiet hours
  assert.deepEqual(times, ['2026-12-24T09:00', '2026-12-24T11:30', '2026-12-25T00:00', '2026-12-25T08:00', '2026-12-25T09:00'].map(at));
  const slots = { slots: [540, 720, 1200], gap: 0, quietStart: 0, quietEnd: 0 };
  assert.deepEqual(layoutCapped({ rule: slots, cap: 2, taken: [at('2026-12-24T12:00')] }, 3, start + 1),
    ['2026-12-24T20:00', '2026-12-25T09:00', '2026-12-25T12:00'].map(at), 'a slot with a fixed post in it is skipped');
}

async function database() {
  const { initDB, getDb, setSetting } = await import('../lib/db');
  const lib = await import('../lib/library');
  const terms = await import('../lib/library-terms');
  const refill = await import('../lib/library-refill');
  const posts = await import('../lib/manual-posts');
  initDB();
  const db = getDb();
  const now = at('2026-12-24T07:00');
  // validatePostInput reads the real clock: without this every post is "already past" once that day is over
  const real = Date.now, started = real();
  Date.now = () => now + real() - started;
  const add = (owner: string, platform: string, name: string) => Number(db.prepare(
    "INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, created_at, updated_at, queue_gap) VALUES (?, ?, ?, ?, 'x', 1, 1, 60)").run(owner, platform, name + platform, name).lastInsertRowid);
  const th = add('me', 'threads', 'a'), ig = add('me', 'instagram', 'a'), yt = add('me', 'youtube', 'a'), theirs = add('them', 'threads', 'b');

  // tags: seeded once, rename follows into the posts, a used one cannot be deleted
  assert.equal(terms.listTerms('me').filter(t => t.kind === 'strategy').length, 24);
  ok(terms.removeTerm('me', terms.listTerms('me').find(t => t.name === '荒謬幽默')!.id));
  assert.ok(!terms.listTerms('me').some(t => t.name === '荒謬幽默'), 'stays deleted');
  // 發文形式: a list of its own; owners from before it existed get the first ones too, and renaming one leaves strategies alone
  const forms = () => terms.listTerms('me').filter(t => t.kind === 'form');
  assert.ok(forms().length >= 2 && forms().every(f => f.note));
  ok(terms.updateTerm('me', forms()[0].id, { name: '出題' }));
  assert.equal(forms()[0].name, '出題');
  ok(terms.addTerm('me', 'form', '對比圖', '左右兩張'));
  ok(terms.removeTerm('me', forms().at(-1)!.id));
  db.prepare("DELETE FROM library_terms WHERE owner_id = 'me' AND kind = 'form'").run();
  assert.equal(forms().length, 0, 'the first ones are put in only once');

  // import: whose account, duplicates, problems go on hold
  assert.match(err(lib.importItems('me', theirs, [{ text: 'x' }])), /帳號/);
  assert.match(err(lib.importItems('me', yt, [{ text: 'x' }])), /Threads 和 IG/);
  assert.match(err(lib.importItems('me', th, [{ text: 'x', media: ['f'.repeat(32) + '.jpg'] }])), /圖片/);
  posts.createScheduledPost('me', th, '以前 發過的！', now - 40 * DAY);
  const topics = ['CSS', 'GitHub', '賺錢'];
  const many = Array.from({ length: 60 }, (_, n) => ({ text: `第 ${n} 篇`, topic: topics[Math.floor(n / 20)], strategies: ['認知攻擊'] }));
  const first = ok(lib.importItems('me', th, [...many, { text: '以前發過的' }, { text: '第0篇' }, { text: '長'.repeat(501) }, { text: '缺圖的', missing: 'a.png' }]));
  assert.deepEqual(first, { added: 62, skipped: 2, held: 2 });
  assert.deepEqual(ok(lib.importItems('me', th, many)), { added: 0, skipped: 60, held: 0 }, 'the same file twice');
  assert.equal(ok(lib.importItems('me', ig, [{ text: '沒圖' }])).held, 1, 'IG needs a picture');
  assert.equal(lib.findDuplicates('me', [{ text: '第 1 篇' }, { text: '新的' }]).size, 1);
  assert.equal(lib.findDuplicates('them', [{ text: '第 1 篇' }]).size, 0, "someone else's library is not mine");
  assert.equal(lib.listItems('them', {}).total, 0);
  assert.deepEqual([lib.listItems('me', { state: 'hold' }).total, lib.listItems('me', { topic: 'CSS' }).total, lib.listItems('me', { strategy: '認知攻擊' }).total, lib.listItems('me', { q: '缺圖' }).total], [3, 20, 60, 1]);
  const css = terms.listTerms('me').find(t => t.name === 'CSS')!;
  assert.match(err(terms.removeTerm('me', css.id)), /20 篇/);
  const attack = terms.listTerms('me').find(t => t.name === '認知攻擊')!;
  ok(terms.updateTerm('me', attack.id, { name: '打臉' }));
  assert.equal(lib.listItems('me', { strategy: '打臉' }).total, 60);

  // fixing what stopped a post lets it go; a missing picture needs a picture or an explicit 可發
  const held = (q: string) => lib.listItems('me', { q, accountId: th }).rows[0];
  ok(lib.updateItems('me', [held('長長').id], { text: '短了' }));
  assert.equal(held('短了').state, 'ready');
  ok(lib.updateItems('me', [held('缺圖的').id], { text: '缺圖的，改了字' }));
  assert.equal(held('缺圖的').state, 'hold');
  ok(lib.updateItems('me', [held('缺圖的').id], { status: 'ready' }));
  assert.equal(held('缺圖的').state, 'ready');
  assert.equal(ok(lib.updateItems('them', [held('短了').id], { topic: 'x' })).changed, 0, 'not yours');

  // a series whose next number is on hold says so on the ones behind it
  ok(lib.importItems('me', ig, [1, 2].map(n => ({ text: `S${n}`, series: '卡', seriesNumber: n }))));
  const [s1, s2] = lib.listItems('me', { series: '卡' }).rows;
  db.prepare("UPDATE library_items SET status = 'ready' WHERE id = ?").run(s2.id);
  assert.deepEqual(lib.listItems('me', { series: '卡' }).rows.map(r => r.stuck_behind), [null, 1]);
  assert.equal(lib.deleteItems('me', [s1.id, s2.id]), 2);

  // off by default; with 急停 on nothing moves
  assert.equal(refill.refillAccount(th, now), 0);
  setSetting('kill_switch', 'true');
  assert.equal(ok(refill.setRefill('me', th, { enabled: true, perDay: 5 }, now)).added, 0);
  setSetting('kill_switch', 'false');
  assert.match(err(refill.setRefill('them', th, { enabled: true })), /找不到/);
  assert.match(err(refill.setRefill('me', th, { perDay: 16 })), /15/);

  // two days ahead, at most 5 a day with the hand-made fixed one counted, and a fixed post a month away does not matter
  const fixed = posts.createScheduledPost('me', th, '手動排的', at('2026-12-24T10:00'));
  posts.createScheduledPost('me', th, '很遠', now + 30 * DAY);
  const added = refill.refillAccount(th, now);
  type Row = { id: number; scheduled_at: number; topic: string | null };
  const queue = () => db.prepare("SELECT p.id, p.scheduled_at, i.topic FROM scheduled_posts p LEFT JOIN library_items i ON i.post_id = p.id WHERE p.account_id = ? AND p.status = 'scheduled' AND p.scheduled_at BETWEEN ? AND ? ORDER BY p.scheduled_at").all(th, now, now + 5 * DAY) as unknown as Row[];
  const countDays = (times: number[]) => {
    const n = new Map<number, number>();
    times.forEach(t => n.set(dayStart(t), (n.get(dayStart(t)) ?? 0) + 1));
    return [...n.values()];
  };
  const perDay = () => countDays(queue().map(q => q.scheduled_at));
  assert.ok(added >= 9 && Math.max(...perDay()) === 5, `added ${added}, ${perDay()}`);
  assert.ok(queue().every(q => q.scheduled_at <= now + 2 * DAY));
  assert.ok(queue().every((q, n, all) => n === 0 || q.scheduled_at - all[n - 1].scheduled_at >= HOUR), 'an hour apart, around the fixed one');
  const tags = queue().filter(q => q.topic !== null).map(q => q.topic);
  assert.ok(tags.every((t, n) => n === 0 || t !== tags[n - 1]), `topics alternate: ${tags}`);
  assert.equal(refill.refillAccount(th, now), 0, 'already full');

  // queue changes keep the cap: taking one out moves the rest up, never a 6th on a day
  const second = queue().filter(q => q.id !== fixed)[1];
  assert.ok(posts.cancelScheduledPost('me', second.id));
  assert.ok(Math.max(...perDay()) <= 5);
  assert.equal(lib.listItems('me', { state: 'pulled' }).total, 1);
  assert.equal(refill.refillAccount(th, now), 1, 'the hole at the end is filled');
  const pulled = lib.listItems('me', { state: 'pulled' }).rows[0].id;
  ok(lib.updateItems('me', [pulled], { status: 'ready' }));
  assert.equal(lib.listItems('me', { state: 'pulled' }).total, 0);

  // queued: tags can change, words cannot (they are the queue's); recall brings them back as they are there
  const q = lib.listItems('me', { state: 'queued' }).rows[0];
  assert.deepEqual([ok(lib.updateItems('me', [q.id], { text: 'x' })).blocked, ok(lib.updateItems('me', [q.id], { topic: '新主題' })).changed], [1, 1]);
  assert.equal(lib.deleteItems('me', [q.id]), 0);
  assert.equal(lib.recallItems('them', [q.id]), 0);
  assert.equal(lib.recallItems('me', [q.id]), 1);
  assert.equal(lib.listItems('me', { state: 'hold', topic: '新主題' }).total, 1);
  assert.equal(lib.deleteItems('me', [q.id]), 1);

  // taken out in 貼文紀錄 after an edit there: 可發 keeps the edited words
  const e = lib.listItems('me', { state: 'queued' }).rows[0];
  const ePost = db.prepare('SELECT post_id, (SELECT scheduled_at FROM scheduled_posts WHERE id = post_id) t FROM library_items WHERE id = ?').get(e.id) as { post_id: number; t: number };
  posts.updateScheduledPost('me', ePost.post_id, '在佇列改過', ePost.t);
  posts.cancelScheduledPost('me', ePost.post_id);
  ok(lib.updateItems('me', [e.id], { status: 'hold' }));
  assert.equal(lib.listItems('me', { q: '在佇列改過', state: 'hold' }).total, 1);

  // a wrong day keeps a post on hold, and nothing is cut off a long one
  assert.equal(ok(lib.importItems('me', ig, [{ text: '壞日期', expiresAt: '2026-12-2X' }, { text: '長'.repeat(12_000) }])).held, 2);
  assert.ok(lib.listItems('me', { accountId: ig }).rows.some(r => r.text.length === 12_000));
  assert.equal(ok(lib.importItems('me', th, [{ text: '壞日期', expiresAt: '2026-12-2X' }])).held, 1);

  // fewer a day while it is off, then on again: the posts already queued spread out, and one pushed past its last day goes back
  ok(refill.setRefill('me', th, { enabled: false }, now));
  const lastToday = queue().filter(x => x.topic !== null && dayStart(x.scheduled_at) === dayStart(now)).pop()!;
  db.prepare("UPDATE library_items SET expires_at = '2026-12-24' WHERE post_id = ?").run(lastToday.id);
  ok(refill.setRefill('me', th, { perDay: 2 }, now));
  ok(refill.setRefill('me', th, { enabled: true }, now));
  assert.ok(Math.max(...perDay()) <= 2, `after 2 a day: ${perDay()}`);
  assert.ok(!queue().some(x => x.id === lastToday.id), 'expired by the move: out of the queue');
  ok(refill.setRefill('me', th, { perDay: 5 }, now));

  // three library posts in a row fail → it stops itself; switched on again it starts counting anew
  const sent = queue().filter(x => x.topic !== null).slice(0, 3);
  sent.forEach((x, n) => db.prepare("UPDATE scheduled_posts SET status = 'failed', attempted_at = ? WHERE id = ?").run(now + HOUR + n, x.id));
  assert.equal(refill.refillAccount(th, now + 2 * HOUR), 0);
  const setting = () => refill.listRefill('me').find(x => x.account_id === th)!;
  assert.equal(setting().enabled, false);
  assert.match(setting().note, /連續 3 篇/);
  assert.ok(ok(refill.setRefill('me', th, { enabled: true }, now + 3 * HOUR)).added > 0);
  assert.deepEqual([setting().enabled, setting().note], [true, '']);
  assert.ok(!refill.listRefill('me').some(x => x.account_id === yt));

  // 重排 joins fixed posts to the line; the cap still holds
  posts.respaceScheduledPosts('me', th, 10, 60, 480, now + 3 * HOUR);
  const all = db.prepare("SELECT scheduled_at t FROM scheduled_posts WHERE account_id = ? AND status = 'scheduled'").all(th) as { t: number }[];
  assert.ok(Math.max(...countDays(all.map(x => x.t))) <= 5, `after 重排: ${countDays(all.map(x => x.t))}`);
  db.close();
}

async function main() {
  parsing();
  picking();
  capping();
  await database();
  console.log('library: all passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may still hold the db file */ }
});
