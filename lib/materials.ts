import { and, desc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { getOrm, logAudit } from './db';
import { libraryItems as i, libraryMaterials as mt, type ContentType, type MaterialKind } from './schema';
import { badDay, cleanDay } from './library-parse';
import { termName } from './library-terms';
import { MATERIAL_KINDS } from './material-kinds';

export { MATERIAL_KINDS, OWN_KINDS } from './material-kinds';

// 研究素材庫: GitHub projects, books, cases, own experiences… Each one can become several posts with different angles
// (lib/library-ai.ts). A 時效 material is checked here once, and its posts still in the library take that date.

type Result<T> = { ok: T } | { error: string };


const MAX_TITLE = 200, MAX_URL = 2000, MAX_NOTES = 20_000;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** Too long is refused, never cut short (notes are research; losing the end silently is worse than an error). */
const tooLong = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > max;

export interface Material {
  id: number; kind: MaterialKind; title: string; url: string; notes: string; topic: string; content_type: ContentType;
  verified_at: string; expires_at: string; ai_status: string; ai_note: string; created_at: number; updated_at: number;
  /** posts written from it, and how many of those already went out */
  posts: number; posted: number;
}

export interface MaterialFilter { q?: string; kind?: string; type?: string; check?: string }

function where(ownerId: string, f: MaterialFilter): SQL | undefined {
  const parts: (SQL | undefined)[] = [eq(mt.ownerId, ownerId)];
  if (f.q) parts.push(sql`(instr(lower(${mt.title}), lower(${f.q})) > 0 OR instr(lower(${mt.notes}), lower(${f.q})) > 0 OR instr(lower(${mt.url}), lower(${f.q})) > 0)`);
  if (f.kind && f.kind in MATERIAL_KINDS) parts.push(eq(mt.kind, f.kind as MaterialKind));
  if (f.type === 'timely' || f.type === 'evergreen') parts.push(eq(mt.contentType, f.type));
  if (f.check === 'todo') parts.push(and(eq(mt.contentType, 'timely'), eq(mt.verifiedAt, '')));
  return and(...parts);
}

/** 'writing' only counts while this process is really writing (a restart stops it halfway). */
export const writingNow = new Set<number>();

export function listMaterials(ownerId: string, filter: MaterialFilter = {}): Material[] {
  const counts = new Map<number, { posts: number; posted: number }>();
  for (const r of getOrm().select({ id: i.materialId, posts: sql<number>`count(*)`.mapWith(Number), posted: sql<number>`sum(CASE WHEN ${i.postId} IS NOT NULL THEN 1 ELSE 0 END)`.mapWith(Number) })
    .from(i).where(and(eq(i.ownerId, ownerId), sql`${i.materialId} IS NOT NULL`)).groupBy(i.materialId).all()) counts.set(r.id!, { posts: r.posts, posted: r.posted ?? 0 });
  return getOrm().select().from(mt).where(where(ownerId, filter)).orderBy(desc(mt.id)).all().map(r => ({
    id: r.id, kind: r.kind, title: r.title, url: r.url, notes: r.notes, topic: r.topic, content_type: r.contentType,
    verified_at: r.verifiedAt, expires_at: r.expiresAt, created_at: r.createdAt, updated_at: r.updatedAt,
    ai_status: r.aiStatus === 'writing' && !writingNow.has(r.id) ? 'error' : r.aiStatus,
    ai_note: r.aiStatus === 'writing' && !writingNow.has(r.id) ? '寫到一半中斷了，再按一次' : r.aiNote,
    posts: counts.get(r.id)?.posts ?? 0, posted: counts.get(r.id)?.posted ?? 0,
  }));
}

export function getMaterial(ownerId: string, id: number): Material | null {
  return listMaterials(ownerId).find(m => m.id === id) ?? null;
}

export interface MaterialInput { kind?: unknown; title?: unknown; url?: unknown; notes?: unknown; topic?: unknown; contentType?: unknown; verifiedAt?: unknown; expiresAt?: unknown }

function fieldsFrom(raw: MaterialInput, partial: boolean): Result<Partial<typeof mt.$inferInsert>> {
  const set: Partial<typeof mt.$inferInsert> = {};
  if (raw.kind !== undefined || !partial) {
    if (!(typeof raw.kind === 'string' && raw.kind in MATERIAL_KINDS)) return { error: '素材類型不對' };
    set.kind = raw.kind as MaterialKind;
  }
  if (tooLong(raw.title, MAX_TITLE)) return { error: `名字最多 ${MAX_TITLE} 字` };
  if (tooLong(raw.url, MAX_URL)) return { error: '網址太長了' };
  if (tooLong(raw.notes, MAX_NOTES)) return { error: `筆記太長了，最多 ${MAX_NOTES.toLocaleString()} 字` };
  if (raw.title !== undefined || !partial) {
    const title = str(raw.title, MAX_TITLE);
    if (!title) return { error: '素材要有名字' };
    set.title = title;
  }
  if (raw.url !== undefined) {
    const url = str(raw.url, MAX_URL);
    if (url && !/^https?:\/\/\S+$/.test(url)) return { error: '網址要用 http 開頭' };
    set.url = url;
  }
  if (raw.notes !== undefined) set.notes = str(raw.notes, MAX_NOTES);
  if (raw.topic !== undefined) set.topic = termName(raw.topic);
  if (raw.contentType !== undefined) {
    if (raw.contentType !== 'evergreen' && raw.contentType !== 'timely') return { error: '類型不對' };
    set.contentType = raw.contentType;
  }
  for (const key of ['verifiedAt', 'expiresAt'] as const) {
    if (raw[key] === undefined) continue;
    const day = cleanDay(str(raw[key], 20));
    if (raw[key] !== '' && !day) return { error: '日期要寫成 2026-12-24' };
    set[key] = day;
  }
  const wrong = badDay({ verifiedAt: set.verifiedAt ?? '', expiresAt: set.expiresAt ?? '' });
  return wrong ? { error: wrong } : { ok: set };
}

export function addMaterial(ownerId: string, raw: MaterialInput, now = Date.now()): Result<number> {
  const fields = fieldsFrom(raw, false);
  if ('error' in fields) return fields;
  const row = getOrm().insert(mt).values({ ...fields.ok, ownerId, title: fields.ok.title!, createdAt: now, updatedAt: now }).returning({ id: mt.id }).get();
  logAudit('material_added', String(row.id));
  return { ok: row.id };
}

/** Its posts still in the library follow a new 查證 date (時效 ones) and 到期日 (all of them); queued posts keep theirs. */
export function updateMaterial(ownerId: string, id: number, raw: MaterialInput, now = Date.now()): Result<{ posts: number }> {
  const fields = fieldsFrom(raw, true);
  if ('error' in fields) return fields;
  const orm = getOrm();
  const old = orm.select().from(mt).where(and(eq(mt.id, id), eq(mt.ownerId, ownerId))).get();
  if (!old) return { error: '找不到這筆素材' };
  let posts = 0;
  orm.transaction(tx => {
    tx.update(mt).set({ ...fields.ok, updatedAt: now }).where(eq(mt.id, id)).run();
    const waiting = and(eq(i.ownerId, ownerId), eq(i.materialId, id), isNull(i.postId));
    const touched = new Set<number>();
    const follow = (set: Partial<typeof i.$inferInsert>, where: SQL | undefined) => {
      for (const r of tx.update(i).set({ ...set, updatedAt: now }).where(where).returning({ id: i.id }).all()) touched.add(r.id);
    };
    if (fields.ok.verifiedAt !== undefined && fields.ok.verifiedAt !== old.verifiedAt) follow({ verifiedAt: fields.ok.verifiedAt }, and(waiting, eq(i.contentType, 'timely')));
    if (fields.ok.expiresAt !== undefined && fields.ok.expiresAt !== old.expiresAt) follow({ expiresAt: fields.ok.expiresAt }, waiting);
    posts = touched.size;
  });
  return { ok: { posts } };
}

/** The posts written from it stay; they only lose the link. */
export function removeMaterial(ownerId: string, id: number): boolean {
  if (writingNow.has(id)) return false;
  const orm = getOrm();
  let gone = false;
  orm.transaction(tx => {
    gone = Number(tx.delete(mt).where(and(eq(mt.id, id), eq(mt.ownerId, ownerId))).run().changes) > 0;
    if (gone) tx.update(i).set({ materialId: null }).where(and(eq(i.ownerId, ownerId), eq(i.materialId, id))).run();
  });
  return gone;
}

export function setAiState(id: number, aiStatus: string, aiNote: string): void {
  getOrm().update(mt).set({ aiStatus, aiNote: aiNote.slice(0, 500), updatedAt: Date.now() }).where(eq(mt.id, id)).run();
}
