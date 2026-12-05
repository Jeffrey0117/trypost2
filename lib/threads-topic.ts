// Threads shows one "topic tag" per post as a chip under the text (API param `topic_tag`).
// A hashtag typed in the text stays visible as text, so when the LAST line of a post is a single
// #tag, we lift it out and send it as the topic tag instead.
// Meta's rules: 1–50 characters, no "." or "&".

const LAST_LINE_TAG = /\n?[ \t]*#([^\s#.&@!?,;:"]{1,50})[ \t]*$/u;

export function splitThreadsTopic(text: string): { text: string; topicTag?: string } {
  const match = LAST_LINE_TAG.exec(text);
  if (!match) return { text };
  const before = text.slice(0, match.index);
  // Only when the tag is on a line of its own (or is the whole post).
  if (before && !match[0].startsWith('\n') && !/\n[ \t]*$/.test(before)) return { text };
  if (/^\d+$/.test(match[1])) return { text }; // "#1" is not a tag on Threads
  return { text: before.replace(/\s+$/, ''), topicTag: match[1] };
}
