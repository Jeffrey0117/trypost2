# 內容庫支援留言 — design

2026-12-29. Jeff, on a post with its link at the end: 「好怪 這種放網址 我以為會放留言，留言多一句話之類的」.

## Rule
On Threads a link does not sit in the post. It goes into the first reply, after a sentence. Instagram has no replies
here, so its posts stay as written.

## What moves (`linksToReply`, lib/post-replies.ts)
- Whole lines that are a link, maybe with a bullet or a short label (`官網：https://…`), and a line ending in 「：」 right
  above one. Links inside a sentence or code are part of the words and stay.
- A reply that is already there gets the link; otherwise a new one: 「想看的從這裡進去：」 + link.
- Nothing changes when only the link would remain, or when it does not fit. Running it twice changes nothing more.

## Where
- `library_items.replies`: same shape as `scheduled_posts.replies`. 補貨 hands them to the queue; 收回 and 已撤下 bring
  them back as they are there.
- Import to the library: links move when saved; the preview shows the reply first. New field `reply: 一句話 https://…`.
- AI 寫文: Claude returns a separate `reply`; a link it still leaves in the words is moved. The check run reads both.
- Editor: reply boxes as in 發布貼文, and 「網址移到留言」 for posts from before this feature. Those are not changed by themselves.
- Same post = same words and same links, wherever the links sit. The same words with another link are another post.

## Not done
The import format with times (`## 07:00`) goes straight to the queue and keeps links where they were written.
