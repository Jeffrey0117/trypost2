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
];
for (const [input, expected] of cases) assert.deepEqual(splitThreadsTopic(input), expected, input);
console.log(`ok ${cases.length}`);
