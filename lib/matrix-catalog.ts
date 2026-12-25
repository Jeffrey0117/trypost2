// 矩陣頁的固定平台清單 (from Jeff's 矩陣開帳表 HTML). Rows for these show for every brand; the three PooPi
// platforms can be linked to a connected account instead of typed.
import type { Platform } from './accounts';

export interface CatalogItem { name: string; link: string; tip: string; platform?: Platform }

export const MATRIX_CATALOG: readonly CatalogItem[] = [
  { name: 'Google／Gmail', link: 'https://accounts.google.com/signup', tip: '要獨立登入或收信才另辦。' },
  { name: 'Meta Business Suite', link: 'https://business.facebook.com/', tip: '有可用的管理帳戶就沿用。' },
  { name: 'Instagram', link: 'https://www.instagram.com/accounts/emailsignup/', tip: '登記品牌帳號。', platform: 'instagram' },
  { name: 'Threads', link: 'https://www.threads.net/', tip: '登記要發文的帳號。', platform: 'threads' },
  { name: 'YouTube', link: 'https://studio.youtube.com/', tip: '可沿用 Google 帳號建立或管理頻道。', platform: 'youtube' },
  { name: 'GitHub', link: 'https://github.com/', tip: '沿用個人帳戶，填品牌 repo 或 Organization。' },
  { name: 'Dcard', link: 'https://www.dcard.tw/', tip: '需要合適的看板才開。' },
  { name: '巴哈姆特', link: 'https://www.gamer.com.tw/', tip: '需要合適的板位或小屋才開。' },
  { name: 'Medium', link: 'https://medium.com/', tip: '可以沿用同一作者帳號。' },
  { name: 'iT 邦幫忙', link: 'https://ithelp.ithome.com.tw/', tip: '可沿用真實作者帳號。' },
  { name: 'Search Console', link: 'https://search.google.com/search-console', tip: '沿用 Google 帳號，新增網站資源。' },
  { name: 'Cloudflare', link: 'https://dash.cloudflare.com/', tip: '沿用現成帳號，填這個品牌的專案。' },
  { name: 'TikTok', link: 'https://www.tiktok.com/', tip: '有短影音計畫再開。' },
  { name: 'Facebook 粉專', link: 'https://www.facebook.com/pages/create/', tip: '沿用 Facebook 帳號管理粉專。' },
  { name: 'LINE 官方帳號', link: 'https://www.linebiz.com/tw/', tip: '需要客服入口再開。' },
  { name: 'Tally', link: 'https://tally.so/', tip: '需要表單才開；可沿用帳戶。' },
  { name: 'Resend', link: 'https://resend.com/', tip: '要寄系統通知再啟用。' },
  { name: 'Show HN', link: 'https://news.ycombinator.com/showhn.html', tip: '有可體驗的產品再發布。' },
];

export const MATRIX_STATES = ['待確認', '可申請', '未申請', '申請中', '卡住', '已開通／待測', '已開通', '略過'] as const;
export type MatrixState = typeof MATRIX_STATES[number];
export const LINKED_STATE: MatrixState = '已開通';

/** Status words used by older versions of the HTML sheet. */
const OLD_STATES: Record<string, MatrixState> = {
  '準備中': '申請中', '已申請／待驗證': '申請中', '已開通／待測試': '已開通／待測', '可使用': '已開通', '可發文': '已開通', '不適用': '略過',
};

export function normalizeState(value: unknown): MatrixState {
  if (typeof value !== 'string') return '待確認';
  if ((MATRIX_STATES as readonly string[]).includes(value)) return value as MatrixState;
  return OLD_STATES[value] ?? '待確認';
}

export const catalogItem = (name: string) => MATRIX_CATALOG.find(c => c.name === name);

/** Only http(s) links are kept or shown; anything else reads as no link. */
export function safeUrl(value: string): string {
  try {
    const u = new URL(value.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
}

export function profileUrl(platform: Platform, username: string, userId: string): string {
  if (platform === 'instagram') return `https://www.instagram.com/${encodeURIComponent(username)}/`;
  if (platform === 'threads') return `https://www.threads.net/@${encodeURIComponent(username)}`;
  if (platform === 'dcard') return `https://www.dcard.tw/@${encodeURIComponent(username)}`;
  return `https://www.youtube.com/channel/${encodeURIComponent(userId)}`;
}
