# 內容庫 (Power 文 stage 1) — design

2026-12-23, approved in chat. Stage 1 of three: library + import + tags + auto refill. Stage 2 (research material,
AI writing, similar-text check, HTML pictures, source checking) and stage 3 (analysis) are separate work.

## Why
Jeff wants half a year of posts (~2,700, up to 15 a day) that go out without dates in the files, with topics and
narrative strategies mixed. Knowledge × strategy is what he will later compare, so every post keeps its tags.

## Approaches
1. **Library table + a refill job that keeps the existing queue two days full (picked).** Queue, publishing, media
   stay as they are; order, spacing and wording can change until two days before.
2. Schedule all 2,700 at once: the dashboard loads 200 posts farthest-first (the near ones vanish), and every
   spacing change moves the whole line.
3. A separate system over the integration API: second login, accounts and publishing again.

## Rules
- Import page takes three formats: timed pack (unchanged), `## POST-0001` + metadata, bodies separated by `---`.
  Preview flags duplicates, over 500 characters, missing pictures; flagged posts are unticked. Ticked anyway, a
  post with a problem goes in as 暫停. A same-account duplicate is always skipped by the server.
- State of an item: 可發 (ready) / 暫停 (hold) are stored; 佇列中 / 已發 / 失敗 / 已撤下 come from its scheduled post.
- Refill, per account, off by default, every 10 minutes: fill the next 48 h, at most N (≤15) posts per Taipei day,
  hand-made posts counted. Skipped during 急停. Stops itself after 3 library posts in a row failed.
- The cap also holds when the queue is laid out again (cancel, 重排, new slots).
- Pick: same topic as the previous post is avoided first, then same series, shared strategies, recent topics; ties
  go to the topic with most posts left, then import order. A numbered series post waits for lower numbers.
- 時效文 needs a 查證日期, and goes out only until its expiry day (or 30 days after the check when none is given).
- Tags (topic, strategy, series) are the owner's lists; the 24 strategies and 5 topics are seeded once. Rename
  changes every post; a tag in use cannot be deleted.
- Instagram and Threads accounts only (YouTube needs video).

## Data
- `library_items` (tags and text; `post_id` → scheduled_posts once queued), `library_terms`, `library_refill`.
- post_metrics joins through `post_id`, so stage 3 has tagged numbers from the first post on.

## Known limits
Threads gives no per-post saves, new follows or link clicks (clicks are per account and URL).
