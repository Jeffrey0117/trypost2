import { and, asc, eq, inArray } from 'drizzle-orm';
import { getOrm, logAudit } from './db';
import { matrixBrands as b, matrixEntries as e, threadsAccounts as a } from './schema';
import type { Platform } from './accounts';
import { catalogItem, LINKED_STATE, MATRIX_CATALOG, normalizeState, profileUrl, safeUrl, type MatrixState } from './matrix-catalog';

// 矩陣頁: per owner, a list of brands; per brand, one row per platform (the fixed catalog + custom ones).
// Only rows something was saved for are stored; the rest come from the catalog with 待確認.

export const MAX_BRANDS = 100;
export const MAX_CUSTOM_ROWS = 100;
export const MAX_NAME = 100;
export const MAX_HANDLE = 150;
export const MAX_URL = 2048;

export interface LinkedAccount { id: number; username: string; display_name: string; avatar_url: string; profile_url: string }
export interface MatrixRow {
  name: string; link: string; tip: string; custom: boolean; platform: Platform | null;
  status: MatrixState; handle: string; url: string; account: LinkedAccount | null;
}
export interface MatrixBrand { id: number; name: string; rows: MatrixRow[] }

type Result<T = true> = { ok: T } | { error: string };

function ownedBrand(ownerId: string, brandId: number): boolean {
  return Boolean(getOrm().select({ id: b.id }).from(b).where(and(eq(b.id, brandId), eq(b.ownerId, ownerId))).get());
}

export function listMatrix(ownerId: string): MatrixBrand[] {
  const orm = getOrm();
  const brands = orm.select({ id: b.id, name: b.name }).from(b).where(eq(b.ownerId, ownerId)).orderBy(asc(b.createdAt), asc(b.id)).all();
  if (brands.length === 0) return [];
  const entries = orm.select({
    brandId: e.brandId, name: e.name, link: e.link, custom: e.custom, status: e.status, handle: e.handle, url: e.url, createdAt: e.createdAt,
    accountId: a.id, platform: a.platform, username: a.username, userId: a.threadsUserId, displayName: a.displayName, avatarUrl: a.avatarUrl,
  }).from(e).leftJoin(a, and(eq(a.id, e.accountId), eq(a.ownerId, ownerId)))
    .where(inArray(e.brandId, brands.map(x => x.id))).orderBy(asc(e.createdAt)).all();

  return brands.map(brand => {
    const mine = entries.filter(x => x.brandId === brand.id);
    const toRow = (name: string, link: string, tip: string, custom: boolean, platform: Platform | null): MatrixRow => {
      const saved = mine.find(x => x.name === name);
      const account = platform && saved?.accountId && saved.platform === platform && saved.username !== null
        ? { id: saved.accountId, username: saved.username, display_name: saved.displayName ?? '', avatar_url: saved.avatarUrl ?? '', profile_url: profileUrl(platform, saved.username, saved.userId ?? '') }
        : null;
      return { name, link, tip, custom, platform, status: normalizeState(saved?.status), handle: saved?.handle ?? '', url: saved?.url ?? '', account };
    };
    const rows = [
      ...MATRIX_CATALOG.map(c => toRow(c.name, c.link, c.tip, false, c.platform ?? null)),
      ...mine.filter(x => x.custom && !catalogItem(x.name)).map(x => toRow(x.name, x.link, '', true, null)),
    ];
    return { id: brand.id, name: brand.name, rows };
  });
}

export function addBrand(ownerId: string, rawName: string): Result<number> {
  const name = rawName.trim().slice(0, MAX_NAME);
  if (!name) return { error: '要給矩陣一個名字' };
  const orm = getOrm();
  const existing = orm.select({ id: b.id }).from(b).where(eq(b.ownerId, ownerId)).all();
  if (existing.length >= MAX_BRANDS) return { error: `矩陣最多 ${MAX_BRANDS} 個` };
  if (orm.select({ id: b.id }).from(b).where(and(eq(b.ownerId, ownerId), eq(b.name, name))).get()) return { error: '已經有這個矩陣' };
  const row = orm.insert(b).values({ ownerId, name, createdAt: Date.now() }).returning({ id: b.id }).get();
  return { ok: row.id };
}

export function addPlatform(ownerId: string, brandId: number, rawName: string, rawLink: string): Result {
  if (!ownedBrand(ownerId, brandId)) return { error: '找不到這個矩陣' };
  const name = rawName.trim().slice(0, MAX_NAME);
  if (!name) return { error: '要給平台一個名字' };
  const link = rawLink.trim() ? safeUrl(rawLink) : '';
  if (rawLink.trim() && !link) return { error: '官方入口網址須以 https:// 或 http:// 開頭' };
  const orm = getOrm();
  if (catalogItem(name) || orm.select({ n: e.name }).from(e).where(and(eq(e.brandId, brandId), eq(e.name, name))).get()) return { error: '已經有這個平台' };
  if (orm.select({ n: e.name }).from(e).where(and(eq(e.brandId, brandId), eq(e.custom, true))).all().length >= MAX_CUSTOM_ROWS) return { error: `自訂平台最多 ${MAX_CUSTOM_ROWS} 個` };
  const now = Date.now();
  orm.insert(e).values({ brandId, name, link, custom: true, createdAt: now, updatedAt: now }).run();
  return { ok: true };
}

export interface EntryPatch { status?: unknown; handle?: unknown; url?: unknown; accountId?: unknown }

/** Saves one row. accountId: a PooPi account of the row's platform links it (and marks it 已開通); null unlinks. */
export function saveEntry(ownerId: string, brandId: number, name: string, patch: EntryPatch): Result {
  if (!ownedBrand(ownerId, brandId)) return { error: '找不到這個矩陣' };
  const orm = getOrm();
  const item = catalogItem(name);
  const saved = orm.select().from(e).where(and(eq(e.brandId, brandId), eq(e.name, name))).get();
  if (!item && !saved) return { error: '找不到這個平台' };

  const set: Partial<typeof e.$inferInsert> = {};
  if (patch.status !== undefined) {
    if (normalizeState(patch.status) !== patch.status) return { error: '狀態不對' };
    set.status = patch.status as MatrixState;
  }
  if (patch.handle !== undefined) {
    if (typeof patch.handle !== 'string' || patch.handle.length > MAX_HANDLE) return { error: `帳號名稱最多 ${MAX_HANDLE} 字` };
    set.handle = patch.handle;
  }
  if (patch.url !== undefined) {
    // Kept as typed (the sheet saves while you type); only valid http(s) links are ever shown as links.
    if (typeof patch.url !== 'string' || patch.url.length > MAX_URL) return { error: '網址太長' };
    set.url = patch.url;
  }
  if (patch.accountId !== undefined) {
    if (patch.accountId === null) set.accountId = null;
    else {
      const id = Number(patch.accountId);
      const account = Number.isInteger(id) ? orm.select({ platform: a.platform }).from(a).where(and(eq(a.id, id), eq(a.ownerId, ownerId))).get() : undefined;
      if (!account) return { error: '找不到這個帳號' };
      if (!item?.platform || account.platform !== item.platform) return { error: '這個平台不能連這個帳號' };
      set.accountId = id;
      set.status = LINKED_STATE;
    }
  }
  const now = Date.now();
  orm.insert(e).values({ brandId, name, createdAt: now, ...set, updatedAt: now })
    .onConflictDoUpdate({ target: [e.brandId, e.name], set: { ...set, updatedAt: now } }).run();
  return { ok: true };
}

// ---------- 匯入舊表 (the HTML sheet's 「匯出 JSON」, version 1) ----------

interface LegacyRow { name?: unknown; link?: unknown; status?: unknown; handle?: unknown; url?: unknown }
interface LegacyBrand { name?: unknown; rows?: unknown }

export function isLegacyBackup(x: unknown): x is { version: 1; brands: LegacyBrand[] } {
  const v = x as { version?: unknown; brands?: unknown } | null;
  return v?.version === 1 && Array.isArray(v.brands) && v.brands.length > 0 && v.brands.length <= MAX_BRANDS
    && v.brands.every(br => br && typeof (br as LegacyBrand).name === 'string' && Array.isArray((br as LegacyBrand).rows));
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v : '').slice(0, max);

/** Brands merge by name, rows by platform name. Linked PooPi accounts are left as they are. Returns rows written. */
export function importLegacy(ownerId: string, backup: unknown): Result<number> {
  if (!isLegacyBackup(backup)) return { error: '這不是可匯入的矩陣備份' };
  const orm = getOrm();
  let written = 0;
  orm.transaction(tx => {
    for (const legacy of backup.brands) {
      const name = str(legacy.name, MAX_NAME).trim();
      if (!name) continue;
      let brandId = tx.select({ id: b.id }).from(b).where(and(eq(b.ownerId, ownerId), eq(b.name, name))).get()?.id;
      if (brandId === undefined) brandId = tx.insert(b).values({ ownerId, name, createdAt: Date.now() }).returning({ id: b.id }).get().id;
      const rows = (legacy.rows as LegacyRow[]).filter(r => r && typeof r.name === 'string').slice(0, MATRIX_CATALOG.length + MAX_CUSTOM_ROWS);
      for (const r of rows) {
        const rowName = str(r.name, MAX_NAME).trim();
        if (!rowName) continue;
        const custom = !catalogItem(rowName);
        const status = normalizeState(r.status), handle = str(r.handle, MAX_HANDLE), url = str(r.url, MAX_URL);
        // A catalog row nobody touched is not worth a stored row.
        if (!custom && status === '待確認' && !handle && !url) continue;
        const now = Date.now();
        tx.insert(e).values({ brandId, name: rowName, link: custom ? safeUrl(str(r.link, MAX_URL)) : '', custom, status, handle, url, createdAt: now, updatedAt: now })
          .onConflictDoUpdate({ target: [e.brandId, e.name], set: { status, handle, url, updatedAt: now } }).run();
        written++;
      }
    }
  });
  logAudit('matrix_imported', `owner=${ownerId} rows=${written}`);
  return { ok: written };
}
