// 圖卡: cleaning what the userscript sends, the 連線碼, own-only rows, and Claude's answer merged back.
// Run: npm run test:cards
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-cards-'));
process.env.THREADS_DATA_DIR = root;

const AVATAR = 'data:image/jpeg;base64,/9j/AAAA';
const sent = {
  series: '看懂工程師推特', title: 'Bob 這篇在說什麼？',
  op: { name: 'Bob', handle: '@bob', likes: '1.2K', time: '3h', en: 'ship it', zh: '運送它' },
  replies: [
    { name: 'Amy', handle: '@amy', likes: '40', en: 'lol', zh: '哈哈' },
    { name: 'Cat', handle: '@cat', likes: null, en: 'no', zh: '不', reply: { name: 'Bob', handle: '@bob', likes: null, en: 'yes', zh: '是' } },
  ],
  explain: [{ heading: '這篇在說什麼', notes: ['x'] }],
  caption: '', source: 'x.com/bob', sign: 'XCard',
  avatars: { bob: AVATAR, amy: 'javascript:alert(1)', 'bad handle': AVATAR },
  extra: 'dropped',
};

async function main() {
  const { initDB } = await import('../lib/db');
  const cards = await import('../lib/cards');
  initDB();

  // cleaning: unknown fields dropped, only real image data URLs kept as avatars, a post is required
  const clean = cards.cleanCardData(sent)!;
  assert.deepEqual(Object.keys(clean.avatars), ['bob'], 'only safe image data URLs, keyed by a plain handle');
  assert.equal((clean as unknown as Record<string, unknown>).extra, undefined);
  assert.equal(clean.replies[1].reply?.zh, '是');
  assert.equal(cards.cleanCardData({ op: { name: 'x' } }), null, 'no post text = unusable');
  assert.equal(cards.cleanCardData('nope'), null);

  // 連線碼: same code every time, maps back to its owner, nonsense maps to no one
  const token = cards.inboxToken('me');
  assert.equal(cards.inboxToken('me'), token);
  assert.equal(cards.ownerOfToken(token), 'me');
  assert.notEqual(cards.inboxToken('you'), token);
  assert.equal(cards.ownerOfToken('x'.repeat(30)), null);
  assert.equal(cards.ownerOfToken(''), null);

  // rows are the owner's only
  const added = cards.addCard('me', sent, 'https://x.com/bob/status/1', 1000);
  assert.ok('ok' in added);
  const id = (added as { ok: number }).ok;
  assert.deepEqual(cards.listCards('me').map(r => [r.id, r.author, r.status]), [[id, 'Bob', 'new']]);
  assert.deepEqual(cards.listCards('you'), []);
  assert.equal(cards.getCard('you', id), null);
  assert.ok('error' in cards.saveCard('you', id, sent), 'others cannot overwrite');
  assert.equal(cards.removeCard('you', id), false, 'others cannot delete');

  // the prompt carries the words, not the pictures
  const prompt = cards.aiPrompt(clean);
  assert.ok(prompt.includes('ship it') && !prompt.includes(AVATAR));

  // Claude's answer: only words merge back; who said it, likes and avatars stay as sent
  const answer = 'sure:\n' + JSON.stringify({
    title: '新標題', caption: '文案 #tag',
    op: { name: 'Hacker', handle: '@evil', zh: '**上線**就對了' },
    replies: [{ zh: '笑死' }, { zh: '才不要', reply: { zh: '要啦' } }],
    explain: [{ heading: '這篇在說什麼', notes: ['一', '二'] }, { heading: '留言在笑什麼', notes: ['<b>Amy</b> 笑了'] }],
  }) + '\nbye';
  const merged = cards.mergeAi(clean, answer)!;
  assert.equal(merged.title, '新標題');
  assert.equal(merged.op.zh, '**上線**就對了');
  assert.equal(merged.op.name, 'Bob', 'names are not Claude\'s to change');
  assert.equal(merged.op.handle, '@bob');
  assert.deepEqual(merged.replies.map(r => r.zh), ['笑死', '才不要']);
  assert.equal(merged.replies[1].reply?.zh, '要啦');
  assert.equal(merged.avatars.bob, AVATAR);
  assert.equal(merged.explain.length, 2);
  assert.equal(cards.mergeAi(clean, 'no json here'), null);

  // writing in the background: done → ready with the words; a failing AI → error, card kept
  assert.ok('ok' in cards.startAiWrite('me', id, async () => answer));
  assert.equal(cards.getCard('me', id)?.status, 'writing');
  await new Promise(r => setTimeout(r, 20));
  const done = cards.getCard('me', id)!;
  assert.equal(done.status, 'ready');
  assert.equal(done.data.caption, '文案 #tag');
  cards.startAiWrite('me', id, async () => { throw new Error('AI 太久沒回'); });
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual([cards.getCard('me', id)?.status, cards.getCard('me', id)?.error], ['error', 'AI 太久沒回']);
  assert.equal(cards.getCard('me', id)?.data.caption, '文案 #tag', 'a failed rewrite keeps the last words');
  assert.ok('error' in cards.startAiWrite('you', id, async () => answer));

  assert.equal(cards.removeCard('me', id), true);
  console.log('cards: all passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may still hold the db file */ }
});
