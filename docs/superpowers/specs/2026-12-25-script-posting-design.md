# 腳本發文：派工給瀏覽器裡的 Tampermonkey 腳本

沒有發文 API 的站（先做 Dcard），由登入中的瀏覽器代發。PooPi 只排工作、記結果，不存那個站的密碼或 cookie。

## 名詞
- **設定檔**（`script_profiles`）：一個瀏覽器設定檔，一組連線碼。資料庫只存雜湊，產生時顯示一次；重新產生或撤銷，舊的立刻失效。
- **腳本發文帳號**：`threads_accounts` 裡 `platform = 'dcard'` 的列，`script_accounts` 記它在哪個設定檔。一個設定檔在同一站只能有一個帳號。
- **工作**（`script_jobs`）：一篇到時間的貼文被哪個設定檔領走、走到哪一步。

## 狀態
| 發生什麼 | 貼文狀態 |
|---|---|
| 時間到，還沒人領 | `scheduled`（等腳本來領） |
| 腳本領走、填寫中、停在發佈前 | `publishing` |
| 回報文章網址 | `posted` |
| 停下（帳號不符、沒登入、遇到驗證…），還沒按發佈 | `failed` + 原因 |
| 停下，但已經按過發佈 | `unknown`（待確認） |
| 領走後 5 分鐘沒消息 | `unknown`（待確認） |

- 只有使用者按「重新發」才會再排一次，程式永遠不自動重發。
- 伺服器自己的發文程式不碰這些帳號，包含「卡住 30 分鐘就放回排隊」那條規則。
- 晚到的「已發出」回報仍然收（claim 要對得上），免得明明發了卻記成沒發。
- 急停時領不到工作。

## API（標頭 `X-Script-Token`）
- `POST /api/script/claim` `{ platform, peek? }` → `{ job | null, waiting, paused }`。`peek` 只看有幾篇，不領。
- `POST /api/script/report` `{ postId, claim, stage, url?, reason? }`，stage：`filling`、`ready`、`sending`、`posted`、`stopped`。`filling`／`ready` 也當心跳用。
- 網址只收那個站的文章網址。

## 腳本
獨立公開 repo `tampermonkey-poopi-poster`，連線碼只存在 Tampermonkey 的儲存空間。
共用部分管領工作、核對帳號、心跳、回報；每個站一個 adapter。Dcard 填好後停下，由本人按發佈。

## 沒做
自動發佈開關、註冊代填、矩陣頁連結、第二個平台。
