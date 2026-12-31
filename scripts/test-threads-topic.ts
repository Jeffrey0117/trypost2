import assert from 'node:assert/strict';
import { splitThreadsTopic } from '../lib/threads-topic';

const cases: [string, { text: string; topicTag?: string }][] = [
  ['每一个我认识的女生都在心理谘商。\n#簡中文學', { text: '每一个我认识的女生都在心理谘商。', topicTag: '簡中文學' }],
  ['內文\n\n#英文學習  ', { text: '內文', topicTag: '英文學習' }],
  ['#只有標籤', { text: '', topicTag: '只有標籤' }],
  ['內文 #不在獨立一行', { text: '內文 #不在獨立一行' }],
  ['內文\n#一 #二', { text: '內文\n#一 #二' }],
  ['內文\n#1', { text: '內文\n#1' }],
  ['內文\n#a.b', { text: '內文\n#a.b' }],
  ['沒有標籤', { text: '沒有標籤' }],
  ['題目\n#[116 學測生]', { text: '題目', topicTag: '116 學測生' }],
  ['題目\n#[a.b]', { text: '題目\n#[a.b]' }],
  ['題目 #[116 學測生]', { text: '題目 #[116 學測生]' }],
];
for (const [input, expected] of cases) assert.deepEqual(splitThreadsTopic(input), expected, input);
console.log(`ok ${cases.length}`);

// 遮字: ||…|| is sent as a Threads spoiler, one entity a line
import { splitSpoilers, MAX_SPOILERS } from '../lib/threads-spoiler';
{
  const hidden = (t: string) => { const s = splitSpoilers(t); return { text: s.text, parts: s.entities.map(e => s.text.slice(e.offset, e.offset + e.length)) }; };
  assert.deepEqual(hidden('答案：\n||C||\n||A 殄||'), { text: '答案：\nC\nA 殄', parts: ['C', 'A 殄'] });
  assert.deepEqual(hidden('||一\n二||'), { text: '一\n二', parts: ['一', '二'] });
  assert.deepEqual(hidden('if (a || b || c)'), { text: 'if (a || b || c)', parts: [] }, 'code stays code');
  for (const code of ['if (a||b||c)', 'f(x)||g(y)||z', 'const v = a || b || c;', 'ok\n  || b\n  || c']) assert.deepEqual(hidden(code), { text: code, parts: [] }, code);
  assert.deepEqual(hidden('正確答案：|| C ||'), { text: '正確答案：C', parts: ['C'] }, 'spaces inside do not give the answer away');
  assert.deepEqual(hidden('|| C ||\n答案||是 D||喔'), { text: 'C\n答案是 D喔', parts: ['C', '是 D'] });
  assert.deepEqual(hidden('沒有'), { text: '沒有', parts: [] });
  // a form upload turns line breaks into \r\n; Threads drops the \r, so positions that count it run past the end and the reply is refused
  assert.deepEqual(hidden('答案：\r\n||C||\r\n||A 殄||'), { text: '答案：\nC\nA 殄', parts: ['C', 'A 殄'] });
  assert.deepEqual(hidden('||一\r\n二||'), { text: '一\n二', parts: ['一', '二'] });
  const many = hidden(Array.from({ length: 12 }, (_, n) => `||第${n}||`).join('\n'));
  assert.equal(many.parts.length, MAX_SPOILERS);
  assert.ok(many.parts.at(-1)!.includes('第11'), 'past the limit the last one covers the rest: an answer is never shown');
  console.log('ok spoilers');
}

// Media shapes: a video plus one image = video with cover.
import { mediaShapeError, splitMedia } from '../lib/post-media';
assert.deepEqual(splitMedia(['a.jpg', 'v.mp4']), { video: 'v.mp4', cover: 'a.jpg', images: [] });
assert.deepEqual(splitMedia(['v.mp4']), { video: 'v.mp4', cover: undefined, images: [] });
assert.deepEqual(splitMedia(['a.jpg', 'b.png']), { images: ['a.jpg', 'b.png'] });
assert.equal(mediaShapeError(['v.mp4', 'a.jpg']), null);
assert.ok(mediaShapeError(['v.mp4', 'a.jpg', 'b.jpg']));
assert.ok(mediaShapeError(['v.mp4', 'w.mp4']));
console.log('ok media');

// 一天幾篇 → evenly spread starting times
import { spreadSlots, parseSlots as parse, formatMinutes } from '../lib/slot-times';
assert.deepEqual(spreadSlots(1), ['12:00']);
assert.deepEqual(spreadSlots(2), ['12:00', '20:00']);
assert.deepEqual(spreadSlots(3), ['09:00', '15:30', '22:00']);
assert.equal(spreadSlots(5).length, 5);
assert.deepEqual(parse('21:00,9:30,bad').map(formatMinutes), ['09:30', '21:00']);
assert.deepEqual(parse('').map(formatMinutes), ['12:00', '20:00']);
console.log('ok slots');

// Queue: after N posts at slots 12:00/20:00, re-flowing onto 09:00 keeps order and spacing.
import { nextSlotAfter } from '../lib/slots';
{
  const base = Date.UTC(2026, 11, 5, 0, 0) - 8 * 3600_000; // 2026-12-05 00:00 Taipei
  const slots = [9 * 60];
  let after = base;
  const times = [0, 1, 2].map(() => (after = nextSlotAfter(after, slots)));
  assert.deepEqual(times.map(t => new Date(t + 8 * 3600_000).toISOString().slice(0, 16)), ['2026-12-05T09:00', '2026-12-06T09:00', '2026-12-07T09:00']);
  console.log('ok queue');
}
