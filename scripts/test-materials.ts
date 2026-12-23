// 第二階段: 相似內容, 研究素材庫, AI 寫文 (with a fake Claude) and its 12 checks, 查證 following the material.
// Run: npm run test:materials
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { overlap, pieces, SimilarIndex, SIMILAR_AT } from '../lib/similar';
import { cleanResults, CHECKS, parseChecks } from '../lib/library-checks';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-materials-'));
process.env.THREADS_DATA_DIR = root;
// anything that reaches lib/db is imported only below, after THREADS_DATA_DIR points at the throwaway folder
const ok = <T>(r: { ok: T } | { error: string }): T => { if ('error' in r) throw new Error(r.error); return r.ok; };
const err = (r: { ok: unknown } | { error: string }) => ('error' in r ? r.error : '');

const CLAMP = '拜託每個做網頁的人一定要研究一下 clamp()。以前光是一個標題的 RWD 字體大小，就可以寫好幾個 media query。現在：font-size: clamp(16px, 3vw, 32px); 一行。真的就一行';
const CLAMP2 = '做網頁的人拜託一定要研究 clamp()。以前一個標題的 RWD 字體大小，要寫好幾個 media query。現在只要 font-size: clamp(16px, 3vw, 32px); 就一行。真的一行就好';
const CLAMP_OTHER = 'clamp() 是 CSS 裡我最常用的函式之一，它讓你設定最小值、理想值、最大值，字體會跟著螢幕寬度縮放，不用再寫一堆斷點。';
const EMBLA = '研究前端的人應該都知道，輪播圖套件真的多到靠北。Swiper、Slick、Splide，每個都有自己的設計方式。但最近在研究 Embla Carousel，我覺得它的設計理念超讚。';

function similarity() {
  assert.ok(overlap(pieces(CLAMP), pieces(CLAMP2)) >= SIMILAR_AT, 'the same post in other words');
  assert.ok(overlap(pieces(CLAMP), pieces(CLAMP_OTHER)) < SIMILAR_AT, 'same subject, another angle');
  assert.ok(overlap(pieces(CLAMP), pieces(EMBLA)) < 0.1);
  const index = new SimilarIndex<string>();
  index.add('clamp', CLAMP);
  index.add('embla', EMBLA);
  index.add('short', '太爽了啦'); // too short to compare: never matches anything
  assert.equal(index.size, 2);
  assert.equal(index.match(CLAMP2)?.id, 'clamp');
  assert.equal(index.match(CLAMP, 'clamp'), null, 'never itself');
  assert.equal(index.match('太爽了啦'), null);
  assert.equal(index.match(CLAMP_OTHER), null);
  // fast enough for a half-year library
  const big = new SimilarIndex<number>();
  const started = Date.now();
  for (let n = 0; n < 2700; n++) big.add(n, `${n} 號文章 ${'網頁工具 AI 賺錢 開源'.repeat(1 + (n % 7))} 第 ${n * 7919} 個觀點：${String(n * 104729).repeat(6)}`);
  for (let n = 0; n < 2700; n += 9) big.match(`${n} 號文章 隨便寫一點不同的東西 ${n}`);
  assert.ok(Date.now() - started < 8000, `2,700 posts took ${Date.now() - started} ms`);
}

async function parsingAi() {
  const { parseChecked, parseWritten } = await import('../lib/library-ai');
  assert.equal((await import('../lib/db')).DATA_DIR, root, 'never the real database');
  const written = parseWritten('好的，以下是：\n{"posts":[{"angle":"推薦","text":"第一篇\\n\\n第二行","strategies":["開源挖寶","免費資源、降低門檻"],"emotion":"興奮","teases_next":true},{"text":""},{"angle":"比較","text":"第二篇","needs_source":true}]}');
  assert.equal(written.length, 2, 'an empty post is dropped');
  assert.equal(written[0].text, '第一篇\n\n第二行');
  assert.deepEqual(written[0].strategies, ['開源挖寶', '免費資源 降低門檻']);
  assert.equal(written[0].teasesNext, true);
  assert.equal(written[1].needsSource, true);
  assert.deepEqual(parseWritten('不是 JSON'), []);
  const checks = parseChecked('{"posts":[{"checks":[{"ok":true,"note":"好"},{"ok":"yes"}]}]}', 2);
  assert.equal(checks.length, 2);
  assert.equal(checks[0].length, CHECKS.length);
  assert.deepEqual(checks[0][0], { ok: true, note: '好' });
  assert.equal(checks[0][1].ok, false, 'an answer that is not true/false counts as not passed');
  assert.ok(checks[1].every(c => !c.ok), 'a post Claude skipped passes nothing');
  assert.equal(cleanResults(null).length, 12);
  assert.equal(parseChecks('壞掉'), null);
}

async function database() {
  const { initDB, getDb } = await import('../lib/db');
  const lib = await import('../lib/library');
  const mats = await import('../lib/materials');
  const ai = await import('../lib/library-ai');
  const sim = await import('../lib/library-similar');
  initDB();
  const db = getDb();
  const add = (owner: string, platform: string, name: string) => Number(db.prepare(
    "INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, created_at, updated_at, queue_gap) VALUES (?, ?, ?, ?, 'x', 1, 1, 60)").run(owner, platform, name + platform, name).lastInsertRowid);
  const th = add('me', 'threads', 'a'), yt = add('me', 'youtube', 'a'), theirs = add('them', 'threads', 'b');

  // materials: add, check input, filter, edit
  assert.match(err(mats.addMaterial('me', { kind: 'nope', title: 'x' })), /類型/);
  assert.match(err(mats.addMaterial('me', { kind: 'github', title: ' ' })), /名字/);
  assert.match(err(mats.addMaterial('me', { kind: 'github', title: 'x', url: 'javascript:alert(1)' })), /http/);
  assert.match(err(mats.addMaterial('me', { kind: 'github', title: 'x', verifiedAt: '2026-02-30' })), /日期/);
  const embla = ok(mats.addMaterial('me', { kind: 'package', title: 'Embla Carousel', url: 'https://www.embla-carousel.com/', notes: 'headless 輪播；只管滑動邏輯', topic: '網頁開發' }));
  const news = ok(mats.addMaterial('me', { kind: 'revenue', title: '某圖片編輯網站營收', notes: '公開披露百萬美元級別年營收', contentType: 'timely' }));
  ok(mats.addMaterial('them', { kind: 'book', title: '別人的書' }));
  assert.equal(mats.listMaterials('me').length, 2, 'only my own');
  assert.equal(mats.listMaterials('me', { check: 'todo' })[0].id, news, '時效, not checked yet');
  assert.equal(mats.listMaterials('me', { kind: 'package' }).length, 1);
  assert.equal(mats.listMaterials('me', { q: 'headless' })[0].id, embla);
  assert.match(err(mats.updateMaterial('them', embla, { title: '偷改' })), /找不到/);
  ok(mats.updateMaterial('me', embla, { notes: 'headless 輪播；只管滑動邏輯；React 有 hook' }));

  // AI writing with a fake Claude: two runs (write, then check), everything lands on hold with its checks
  const prompts: string[] = [];
  const fake = (write: string, check: string) => async (prompt: string) => { prompts.push(prompt); return prompts.length % 2 ? write : check; };
  const pass = JSON.stringify({ checks: CHECKS.map(() => ({ ok: true, note: 'OK' })) });
  const twoPosts = JSON.stringify({ posts: [
    { angle: '套件推薦', text: EMBLA, strategies: ['開源挖寶'], emotion: '興奮', teases_next: false },
    { angle: '設計理念', text: 'Headless UI 的意思是：元件只給你行為，不給你長相。Embla 就是這樣，滑動、慣性、無限循環它處理，畫面你自己切。這種設計最適合喜歡自己切版的人。', strategies: ['術語轟炸'], emotion: '佩服', teases_next: true },
  ] });
  assert.match(err(ai.startWriting('me', embla, { count: 2, accountId: yt, topic: '', series: '', strategies: [], direction: '' }, fake(twoPosts, ''))), /Threads 和 IG/);
  assert.match(err(ai.startWriting('me', embla, { count: 2, accountId: theirs, topic: '', series: '', strategies: [], direction: '' }, fake(twoPosts, ''))), /帳號/);
  await ok(ai.startWriting('me', embla, { count: 2, accountId: th, topic: '', series: '工具挖寶', strategies: ['開源挖寶'], direction: '' },
    fake(twoPosts, JSON.stringify({ posts: [JSON.parse(pass), JSON.parse(pass)] }))));
  assert.match(prompts[0], /Embla Carousel/);
  assert.match(prompts[0], /【工具挖寶 #001】/, 'series header numbers are handed to Claude');
  assert.match(prompts[0], /不要寫「我做了/, 'not the owner\'s own story: no invented experiences');
  assert.match(prompts[1], /12|第 12/);
  let m = mats.getMaterial('me', embla)!;
  assert.equal(m.ai_status, 'done', m.ai_note);
  assert.equal(m.posts, 2);
  const page = lib.listItems('me', { materialId: embla });
  assert.equal(page.rows.length, 2);
  for (const r of page.rows) {
    assert.equal(r.state, 'hold', 'AI posts wait for the owner');
    assert.equal(r.origin, 'ai');
    assert.equal(r.topic, '網頁開發', 'topic from the material');
    assert.equal(r.source, 'https://www.embla-carousel.com/');
    assert.equal(r.checks?.results.length, 12);
  }
  const [first, second] = page.rows;
  assert.deepEqual([first.series, first.series_number, second.series_number], ['工具挖寶', 1, 2]);
  assert.equal(second.checks!.results[10].ok, false, 'teased a next post that does not exist');
  assert.equal(first.checks!.results[10].ok, true);
  assert.equal(lib.listItems('me', { origin: 'ai' }).rows.length, 2);

  // a run whose post is the same as one already there (other words): check #6 fails; Claude's broken answer: an error, nothing added
  prompts.length = 0;
  await ok(ai.startWriting('me', embla, { count: 1, accountId: th, topic: '', series: '', strategies: [], direction: '換個說法' },
    fake(JSON.stringify({ posts: [{ angle: '再推一次', text: EMBLA.replace('超讚', '真的很讚').replace('應該都知道', '都知道') }] }), JSON.stringify({ posts: [JSON.parse(pass)] }))));
  assert.match(prompts[0], /已經寫過的文章/, 'Claude sees what was written from it before');
  const again = lib.listItems('me', { materialId: embla }).rows.find(r => r.angle === '再推一次')!;
  assert.equal(again.checks!.results[5].ok, false);
  assert.match(again.checks!.results[5].note, /很像/);
  assert.ok(again.similar, 'the library table marks it too');
  assert.equal(lib.listItems('me', { similar: 'yes' }).rows.length >= 2, true, 'both of the pair show under 相似');
  await ok(ai.startWriting('me', embla, { count: 1, accountId: th, topic: '', series: '', strategies: [], direction: '' }, fake('我不想寫', '')));
  m = mats.getMaterial('me', embla)!;
  assert.equal(m.ai_status, 'error');
  assert.equal(m.posts, 3);

  prompts.length = 0;
  // 時效: a post needing facts from elsewhere waits for 查證; checking the material lets its posts through
  await ok(ai.startWriting('me', news, { count: 1, accountId: th, topic: '網路賺錢', series: '', strategies: [], direction: '' },
    fake(JSON.stringify({ posts: [{ angle: '商機', text: '我最近在研究一些靠廣告賺錢的工具網站。發現有個線上圖片編輯網站，曾公開披露百萬美元級別的年度營收。工具網站這個商業模式真的值得研究。', needs_source: false }] }),
      JSON.stringify({ posts: [{ checks: CHECKS.map((_, n) => ({ ok: n !== 9, note: n === 9 ? '營收要查證' : 'OK' })) }] }))));
  assert.equal(mats.getMaterial('me', news)!.ai_status, 'done', mats.getMaterial('me', news)!.ai_note);
  const timely = lib.listItems('me', { materialId: news }).rows[0];
  assert.equal(timely.content_type, 'timely');
  assert.equal(timely.verified_at, '');
  assert.equal(lib.listItems('me', { check: 'todo' }).rows.length, 1);
  assert.equal(ok(mats.updateMaterial('me', news, { verifiedAt: '2026-12-23', expiresAt: '2027-01-31' })).posts, 1);
  const checked = lib.listItems('me', { materialId: news }).rows[0];
  assert.deepEqual([checked.verified_at, checked.expires_at], ['2026-12-23', '2027-01-31']);

  // import preview: similar to the library, and within the same file; identical words are 重複, not 相似
  const said = sim.similarToNew('me', [CLAMP, EMBLA.replace('輪播圖套件', '輪播套件'), CLAMP2, CLAMP], n => `第 ${n + 1} 篇`);
  assert.equal(said[0], '');
  assert.match(said[1], /^跟內容庫 #\d+很像/);
  assert.match(said[2], /^跟第 1 篇很像/);
  assert.equal(said[3], '', 'the same words again are 重複, handled elsewhere');

  // GPT review: two materials written into the same series at the same time do not both get the same number
  const gitBook = ok(mats.addMaterial('me', { kind: 'book', title: '為你自己學 Git', notes: '免費線上教材' }));
  const css = ok(mats.addMaterial('me', { kind: 'knowledge', title: 'CSS clamp()', notes: '一行做 RWD 字級' }));
  const opts = { count: 1, accountId: th, topic: '', series: '必修課', strategies: [], direction: '' };
  const slow = (text: string) => { let n = 0; return async () => { n++; await new Promise(r => setTimeout(r, 20)); return n === 1 ? JSON.stringify({ posts: [{ angle: 'x', text }] }) : JSON.stringify({ posts: [JSON.parse(pass)] }); }; };
  await Promise.all([
    ok(ai.startWriting('me', gitBook, opts, slow('【必修課 #001】\n\nAI 幫你改十個檔案之前，先 commit 一次。不然五分鐘開發，三小時考古。'))),
    ok(ai.startWriting('me', css, opts, slow('【必修課 #001】\n\nfont-size: clamp(16px, 3vw, 32px); 一行搞定標題的 RWD 字級，不用再寫一堆 media query。'))),
  ]);
  const numbers = lib.listItems('me', { series: '必修課' }).rows.map(r => [r.series_number, r.text.split('\n')[0]]);
  assert.deepEqual(numbers.map(n => n[0]).sort(), [1, 2], 'one #001, one #002');
  assert.ok(numbers.every(([n, head]) => head === `【必修課 #${String(n).padStart(3, '0')}】`), `the header follows the number: ${JSON.stringify(numbers)}`);

  // GPT review: a material changed while Claude writes: the new posts take its dates as they are now
  let release = () => {};
  const held = new Promise<void>(r => { release = r; });
  let calls = 0;
  const waiting = ok(ai.startWriting('me', css, { ...opts, series: '' }, async () => {
    calls++;
    if (calls === 1) { await held; return JSON.stringify({ posts: [{ angle: 'late', text: '我覺得 clamp() 是近幾年 CSS 最值得學的函式，最小值、理想值、最大值一次給，字級就會自己縮放。' }] }); }
    return JSON.stringify({ posts: [JSON.parse(pass)] });
  }));
  ok(mats.updateMaterial('me', css, { expiresAt: '2026-01-01' }));
  release();
  await waiting;
  assert.equal(lib.listItems('me', { materialId: css }).rows.find(r => r.angle === 'late')?.expires_at, '2026-01-01');

  // GPT review: a new 到期日 reaches every post of the material still in the library, 常青 ones too
  ok(mats.updateMaterial('me', css, { expiresAt: '2026-06-30' }));
  assert.ok(lib.listItems('me', { materialId: css }).rows.every(r => r.expires_at === '2026-06-30'));

  // GPT review: notes that are too long are refused, not cut short
  assert.match(err(mats.addMaterial('me', { kind: 'book', title: '長', notes: '字'.repeat(20_001) })), /太長/);
  assert.match(err(mats.updateMaterial('me', css, { notes: '字'.repeat(20_001) })), /太長/);

  // deleting a material keeps its posts
  assert.equal(mats.removeMaterial('me', embla), true);
  assert.equal(lib.listItems('me', { origin: 'ai' }).rows.length, 7);
  assert.equal(lib.listItems('me', { origin: 'ai' }).rows.filter(r => r.material_id === embla).length, 0);
  db.close();
}

async function main() {
  similarity();
  await parsingAi();
  await database();
  console.log('materials: all passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may still hold the db file */ }
});
