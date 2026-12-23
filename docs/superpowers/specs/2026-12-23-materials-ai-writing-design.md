# 素材庫與 AI 寫文 (Power 文 stage 2) — design

2026-12-23. Stage 2 of three, after the 內容庫 (2026-12-23-content-library-design.md). Jeff said 繼續做 after stage 1
was delivered; the stage 2 list comes from his spec (§8, §9, §11, §14, §15): research material, AI writing, similar-text
check, HTML pictures, source checking. Stage 3 (analysis) is separate.

## Why
Posts should come from things actually studied, not from AI inventing topics. One material becomes several posts
with really different angles; each is checked before the owner lets it go.

## Approaches
1. **Materials table + background `claude -p` runs that drop drafts into the existing library as 暫停 (picked).**
   Reuses the library, refill, tags and publishing as they are; AI never publishes anything by itself.
2. Generate straight into the queue: fast, but AI text would go out unread.
3. A separate writing app over the integration API: second login, tags and library again.

## Rules
- Material: kind (13 kinds from spec §8), title, url, notes, topic, 常青/時效, 查證日期, 到期日. Too-long input is
  refused, never cut. Deleting a material keeps its posts.
- A new 查證日期 on a material reaches its 時效 posts still in the library; a new 到期日 reaches all of them.
- AI 寫文: 1–5 posts per run, account, optional topic / series / strategies / direction. Claude is told the style
  rules, the strategy list, the posts already written from that material (to avoid repeating angles) and the honesty
  rule: only 個人真實經歷 / 自己做過的產品 may be told in first person, and nothing beyond the notes.
- A second Claude run judges the 12 checks of spec §14. #6 (similar) and #11 (teased next post exists) are counted
  locally. A post that needs facts beyond the notes becomes 時效 without a 查證日期, so it cannot go out unchecked.
- Everything AI writes lands as 暫停 with origin `ai`, its angle and checks.
- Series numbers are taken at insert time (no await in between), and the 【series #NNN】 header follows.
- Similar text: two-character pieces, Jaccard ≥ 0.45 (paraphrase ≈ 0.68, same subject other angle ≈ 0.04), MinHash
  bands for speed. Shown in the import preview (unticked), in AI checks, and in the library (filter 很像別篇的).
  Identical words stay 重複, a separate check.
- 做圖: 程式碼卡片, 黑底白字觀點, 步驟流程圖, 以前 vs 現在; 1080×1350 PNG drawn by the browser (html-to-image, the
  圖卡 font route), uploaded as one of the post's pictures. 示意畫面 label for anything made up.
- Claude runs through the owner's subscription (`claude -p`, as 圖卡). No paid API.

## Data
`library_materials`; `library_items` gains `material_id`, `origin`, `angle`, `checks` (JSON).

## Known limits
- Website screenshots are not among the picture templates (would need a server-side browser).
- The similar-text cache keys on counts and lengths of texts; an edit that keeps a post's exact length is seen at the
  next other change. The #11 check does not know if the next post was then skipped as a word-for-word duplicate.
