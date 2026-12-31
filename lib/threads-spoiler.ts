// 遮字 on Threads: what stands between ||two bars|| is covered until the reader taps it (API param `text_entities`).
// Pure (no db). Meta's docs do not say whether offsets count characters or bytes; ours are JS string positions, so keep emoji
// after the covered part. One entity per line, because the docs say nothing about covering a line break.

export const MAX_SPOILERS = 10; // Meta's limit per post
export interface SpoilerEntity { entity_type: 'SPOILER'; offset: number; length: number }

// Code has the same two bars, so they only count when they do not look like an "or":
//   tight ||x||   not right after an ASCII letter, digit, quote or closing bracket (a||b||c)
//   loose || x || on one line, with the line's edge or a non-ASCII character on both outer sides (a || b || c)
const TIGHT = String.raw`(?<![\w)\]"'\x60|])\|\|(?=[^\s|])([\s\S]*?[^\s|])\|\|`;
const LOOSE = String.raw`(?<=^|[^\x00-\x7f])\|\|[ \t]*([^|\n]*[^|\s])[ \t]*\|\|(?=$|[^\x00-\x7f])`;
const HIDDEN = new RegExp(`${LOOSE}|${TIGHT}`, 'gm');

/** Line breaks come out as \n: form uploads store \r\n, Threads drops the \r, and positions that counted it point past the end. */
export function splitSpoilers(input: string): { text: string; entities: SpoilerEntity[] } {
  const marked = input.replace(/\r\n?/g, '\n');
  const entities: SpoilerEntity[] = [];
  let text = '';
  let from = 0;
  for (const match of marked.matchAll(HIDDEN)) {
    text += marked.slice(from, match.index);
    for (const [n, line] of (match[1] ?? match[2]).split('\n').entries()) {
      if (n) text += '\n';
      if (line) entities.push({ entity_type: 'SPOILER', offset: text.length, length: line.length });
      text += line;
    }
    from = match.index + match[0].length;
  }
  text += marked.slice(from);
  if (entities.length <= MAX_SPOILERS) return { text, entities };
  // past the limit the last one covers everything up to the end of the rest: better too much hidden than an answer shown
  const kept = entities.slice(0, MAX_SPOILERS);
  const last = kept[MAX_SPOILERS - 1], end = entities[entities.length - 1];
  return { text, entities: [...kept.slice(0, -1), { ...last, length: end.offset + end.length - last.offset }] };
}

/** The same text without the bars, for places that cannot cover anything (IG, YouTube). */
export const withoutSpoilerMarks = (text: string) => splitSpoilers(text).text;
