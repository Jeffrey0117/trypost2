import type { AppLocale } from './i18n';

type Vars = Record<string, string | number>;

type Dictionary = Record<string, string>;

// Locale code 'id' is the Traditional Chinese UI (kept as 'id' so stored settings stay valid).
const id: Dictionary = {
  dashboard: '總覽', content: '貼文', schedule: '排程', sources: '素材來源', settings: '設定', 'Loading...': '載入中…', 'No data': '沒有資料', Analytics: '成效', Credentials: '帳號連線',
  'Scheduled Today': '今天排程', 'Total Posts': '全部貼文', Posted: '已發出', 'Kill Switch': '急停', 'Total Views': '總觀看', 'Quick Settings': '目前設定', 'Posts per day': '每天幾篇', 'Active hours': '發文時段', Timezone: '時區', 'Edit settings →': '改設定 →', 'Upcoming Schedule': '接下來的排程', 'No upcoming slots': '還沒有排程', 'Recent Posts': '最近貼文', 'No posts yet': '還沒有貼文', 'View all posts →': '看全部貼文 →',
  'Posting Schedule': '發文排程', 'Current Schedule Settings': '目前排程設定', 'Active hours start': '幾點開始', 'Active hours end': '幾點結束', 'Active days': '哪幾天發', "Today's Schedule": '今天的排程', 'No slots scheduled for today': '今天沒有排程', Schedule: '排程', 'Kill Switch ON': '急停中', 'Kill Switch OFF': '正常運作', 'Content Agent': '內容助手', Working: '工作中', 'Active / Waiting': '啟用中／等待', Inactive: '停用', Ready: '就緒', Queue: '佇列', 'Set Active': '啟用', 'Set Inactive': '停用', 'Processing...': '處理中…',
  'Content Agent and publishing are disabled by the kill switch.': '急停中：內容助手和發文都暫停了。', 'Content Agent is inactive.': '內容助手沒有啟用。', 'Content Agent is blocked by the kill switch.': '急停中，內容助手暫停。', 'Waiting in the agent queue.': '排隊中。', 'Agent is preparing content.': '正在抓素材、寫內容。', 'Active, processing the queue serially.': '啟用中，一篇一篇處理。', 'Active, all content is ready.': '啟用中，內容都備好了。', 'Inactive: the agent does not start new content.': '停用：不會再產生新內容。',
  Posts: '貼文', 'Showing {shown} of {total} posts': '顯示 {shown} / {total} 篇', Previous: '上一頁', Next: '下一頁', 'Page {page} of {total}': '第 {page} / {total} 頁', 'View content': '看內容', 'Quality gate failed': '品質檢查沒過', Post: '發出', 'Retry upload': '重新上傳', 'View on Threads': '到 Threads 看', Delete: '刪除',
  Pending: '等待中', Failed: '失敗', Engagement: '互動', 'Posts by Pillar': '各主題篇數', 'Status Distribution': '狀態分布', 'Hook → conversations': '開頭寫法 → 留言數', 'Format → redistribution': '格式 → 轉發數', 'Recent Engagement': '最近互動', Date: '日期', Pillar: '主題', Views: '觀看', Likes: '按讚', Replies: '留言', Reposts: '轉發', Quotes: '引用', Shares: '分享', 'No metrics available yet. Metrics will appear after posts get engagement.': '還沒有數據，貼文有互動後會出現。', 'Not enough evidence yet: {sample}/{minimum} 24-hour snapshots.': '樣本還不夠：{sample}/{minimum} 筆 24 小時數據。', 'No groups have enough samples yet.': '還沒有一組樣本夠多。',
  'Threads Connection': 'Threads 連線', 'Checking status...': '檢查中…', 'Connected as @{username}': '已連線：@{username}', 'Token expired: {date}': '授權到期：{date}', 'Token never expires': '授權不會過期', Reconnect: '重新連線', 'Not connected to Threads': '還沒連 Threads', 'Connect Threads': '連接 Threads', 'Threads API Token Manual': '手動貼 Threads 權杖', 'Threads username': 'Threads 帳號', 'Access Token': '權杖', 'Expires at (optional)': '到期時間（可不填）', 'Save Token': '儲存權杖', 'Saved Credentials': '已存的權杖', 'No credentials saved': '還沒有存權杖', 'Last updated: {date}': '更新於 {date}',
  'Source Registry': '素材來源', 'Export JSON': '匯出 JSON', 'Export CSV': '匯出 CSV', 'Import JSON': '匯入 JSON', 'Add Source': '新增來源', 'Search name or URL': '搜尋名稱或網址', 'All health': '全部狀態', Filter: '篩選', 'Add New Source': '新增來源', Name: '名稱', URL: '網址', Manual: '手動', API: 'API', Webpage: '網頁', Add: '新增', Cancel: '取消', Approved: '已核准', Health: '狀態', 'Last Checked': '上次檢查', Never: '從未', 'No sources yet': '還沒有來源', Unknown: '不明', Live: '正常', Redirect: '轉址', Transient: '暫時失敗', Dead: '失效',
  Settings: '設定', English: '英文', 'Bahasa Indonesia': '印尼文', 'Atur pillar aktif, bobot distribusi, urutan, kebijakan source, dan izin promo tanpa mengubah kode.': '設定要發哪些主題、各佔多少比例、順序、素材來源和能不能帶推廣。', 'Setiap composition mengatur hook, struktur, CTA, panjang, mode standalone/thread, hashtag, dan source-link.': '每種寫法決定開頭、結構、結尾呼籲、長度、單篇或串文、標籤和附不附來源連結。', 'Export settings dan source tanpa token, password hash, history, atau database runtime.': '匯出設定和素材來源，不含權杖、密碼和歷史紀錄。', 'Content Pillars': '內容主題', 'Content Compositions': '寫法', 'Configuration portability': '匯出／匯入設定', System: '系統', 'UI language': '介面語言', 'Content language': '內容語言', 'Posting mode': '發文方式', 'Draft (approval required)': '先審再發', 'Auto-post': '自動發', 'Hermes model': 'Hermes 模型', 'Hermes profile': 'Hermes 設定檔', 'Configuration exported successfully': '已匯出', 'Export failed': '匯出失敗', 'Import failed': '匯入失敗', 'Import succeeded': '已匯入', 'Source policy': '素材規則', 'Any HTTPS': '任何 HTTPS 網址', 'GitHub repo': 'GitHub repo', Language: '語言', Source: '來源', Type: '類型', Length: '長度', Mode: '方式', Active: '啟用', Promo: '推廣', Weight: '比重',
  'Health check failed': '檢查失敗', 'Delete failed': '刪除失敗', 'Failed to add source': '新增失敗', 'Please fill all fields': '每一欄都要填', 'Import format is invalid': '匯入格式不對', 'File JSON is invalid': 'JSON 檔案有誤', 'Dashboard navigation': '後台選單', 'CONTENT CONTROL': '內容控制',
};

const en: Dictionary = {
  'Atur pillar aktif, bobot distribusi, urutan, kebijakan source, dan izin promo tanpa mengubah kode.': 'Configure active pillars, distribution weights, ordering, source policy, and promotion eligibility without changing code.',
  'Setiap composition mengatur hook, struktur, CTA, panjang, mode standalone/thread, hashtag, dan source-link.': 'Each composition controls the hook, structure, CTA, length, standalone/thread mode, hashtags, and source link.',
  'Export settings dan source tanpa token, password hash, history, atau database runtime.': 'Export settings and sources without tokens, password hashes, history, or the runtime database.',
};

function interpolate(value: string, vars?: Vars): string {
  return value.replace(/\{(\w+)\}/g, (_, key: string) => String(vars?.[key] ?? `{${key}}`));
}

export function translateUi(locale: AppLocale, key: string, vars?: Vars): string {
  const value = locale === 'id' ? id[key] || key : en[key] || (key === 'dashboard' ? 'Dashboard' : key);
  return interpolate(value, vars);
}

const zhStatus: Record<string, string> = {
  draft: '草稿', scheduled: '已排程', posted: '已發出', posted_unverified: '已發出，未確認', publishing: '發送中', publish_unknown: '不確定有沒有發出',
  failed: '失敗', quality_failed: '品質檢查沒過', pending: '等待中', preparing: '準備中', processing: '處理中', retrying: '重試中', completed: '完成',
  blocked_agent: '內容助手卡住', blocked_quality: '品質檢查擋下', blocked_source: '素材來源擋下', skipped: '略過', 'On Schedule': '準時',
};

const enStatus: Record<string, string> = {
  draft: 'Draft', scheduled: 'Scheduled', posted: 'Posted', posted_unverified: 'Posted, unverified', publishing: 'Publishing', publish_unknown: 'Publish status unknown',
  failed: 'Failed', quality_failed: 'Quality gate failed', pending: 'Pending', preparing: 'Preparing', processing: 'Processing', retrying: 'Retrying', completed: 'Completed',
  blocked_agent: 'Agent blocked', blocked_quality: 'Blocked by quality gate', blocked_source: 'Source blocked', skipped: 'Skipped',
};

export function labelForStatus(locale: AppLocale, status: string): string {
  return (locale === 'id' ? zhStatus : enStatus)[status] || status;
}
