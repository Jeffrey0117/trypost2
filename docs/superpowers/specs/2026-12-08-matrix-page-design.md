# 矩陣頁 (帳號矩陣) — design

2026-12-08, approved in chat ("好像可以塞進去就好" = a page inside PooPi, not a separate site).

## Why
Jeff kept a standalone HTML sheet (`Downloads/矩陣帳號管理.html`): per brand (Pipee, 切版職人, Newoo…) a list of
18 platforms with status + account name/URL, stored in one browser's localStorage. The IG / Threads / YouTube
accounts are already connected in PooPi; he wants those pulled in instead of typed by hand.

## What
- New sidebar page **矩陣** (`/dashboard/matrix`), per signed-in owner.
- Same sheet as the HTML: brand picker, ＋ 矩陣, ＋ 平台, filter 全部 / 待開/待測 / 已開通, count, one row per
  platform (name + 官方入口 link, status select, 帳號 + 網址), autosave.
- Rows for Instagram / Threads / YouTube get a picker of that platform's PooPi accounts. Picking one links it:
  the row shows the avatar + @name + link to the profile and the status becomes 已開通. 取消連結 goes back to the
  typed fields. Removing the account in PooPi unlinks it automatically (FK ON DELETE SET NULL).
- 匯入舊表: the old HTML's 「匯出 JSON」 file (version 1) can be imported once; brands merge by name, rows by
  platform name, old status words are mapped. No export (data is on the server now).

## Non-goals
- No auto-guessing which account belongs to which brand (Jeff: scope is a setting, not a guess).
- No brand rename/delete, no notes field (the HTML had none in its UI).
- Other 15 platforms stay manual (no API).

## Data
- `matrix_brands(id, owner_id, name, created_at, UNIQUE(owner_id, name))`
- `matrix_entries(brand_id → matrix_brands ON DELETE CASCADE, name, link, status, handle, url,
  account_id → threads_accounts ON DELETE SET NULL, created_at, updated_at, PRIMARY KEY(brand_id, name))`
- The 18-platform catalog (name, official link, tip) lives in code (`lib/matrix-catalog.ts`); an entry row
  exists only once something was saved, or for a custom platform (link set, not in the catalog).

## Approaches considered
1. **Page inside PooPi (picked)** — login and accounts already there; no second deploy.
2. Separate site reading PooPi over the integration API — extra login, extra deploy, only worth it to sell it.
3. Keep the HTML and add a fetch to PooPi — localStorage stays per browser, needs CORS + a key; worst of both.
