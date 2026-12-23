// What the 內容庫 pages share: types and calls to /api/library*.
import type { ItemPatch, ItemState, LibraryRow } from '@/lib/library';
import type { Term } from '@/lib/library-terms';

export type { ItemPatch, ItemState, LibraryRow, Term };
export interface Page { rows: LibraryRow[]; total: number; counts: Record<ItemState, number>; terms: Term[] }
export const PAGE_SIZE = 50;

export const STATE_NAME: Record<ItemState, string> = { ready: '可發', hold: '暫停', queued: '佇列中', posted: '已發', failed: '失敗', pulled: '已撤下' };
/** Still in the library: words, pictures, account and state can change. */
export const inLibrary = (state: ItemState) => state === 'ready' || state === 'hold';

type Reply = { error?: string } & Record<string, unknown>;
export async function call(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: object): Promise<Reply> {
  const res = await fetch(url, body ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { method }).catch(() => null);
  if (!res) return { error: '連不上，等一下再試' };
  const data = await res.json().catch(() => ({})) as Reply;
  return res.ok ? data : { error: data.error || '沒存成功' };
}

const TZ = 'Asia/Taipei';
export const shortTime = (ms: number) => new Date(ms).toLocaleString('zh-TW', { timeZone: TZ, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
