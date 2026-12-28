import { and, asc, desc, eq, inArray, isNull, lt, notInArray, sql, type SQL } from 'drizzle-orm';
import { getOrm, getSetting, logAudit } from './db';
import { accountOwner, notifyOwner } from './push';
import { deleteThreadsPost, publishPost, repostThreadsPost, publishThreadsChain, type PublishOutcome } from './meta-publish';
import { media as mediaTable, scheduledPosts as p, threadsAccounts as a, type PostStatus, scriptJobs } from './schema';

import type { Platform } from './accounts';
import { splitMedia, type PostKind } from './post-media';
import { reflowQueue } from './slots';
import { reconcileInterruptedPosts } from './publish-reconcile';
import { isScriptPlatform, SCRIPT_PLATFORMS } from './script-platforms';
import { expireScriptJobs } from './script-jobs';

// What each platform accepts in one post.
// YouTube takes only a video (the first line becomes its title, the whole text its description); a vertical one
// under 3 minutes shows as a Short. An image next to the video (the IG cover) is simply not sent.
export const PLATFORM_LIMITS: Record<Platform, { label: string; maxText: number; maxImages: number; needsImage: boolean; needsVideo?: boolean; noVideo?: boolean; maxVideoSec: number }> = {
  threads: { label: 'Threads', maxText: 500, maxImages: 20, needsImage: false, maxVideoSec: 5 * 60 },
  instagram: { label: 'Instagram', maxText: 2200, maxImages: 10, needsImage: true, maxVideoSec: 15 * 60 },
  youtube: { label: 'YouTube', maxText: 5000, maxImages: 2, needsImage: true, needsVideo: true, maxVideoSec: 15 * 60 },
  // our own caps, not Dcard's published ones
  dcard: { label: 'Dcard', maxText: 10_000, maxImages: 20, needsImage: false, noVideo: true, maxVideoSec: 0 },
};
// Videos can take Meta several minutes to process, so give a publish attempt plenty of time before calling it stuck.
const STALE_PUBLISHING_MS = 30 * 60 * 1000;

export type ScheduledPostStatus = PostStatus;

export interface ScheduledPost {
  id: number;
  account_id: number;
  username: string | null;
  platform: Platform | null;
  text: string;
  media: string[];
  kind: PostKind;
  /** 1 = 排隊中 (time follows the account's 發文時段), 0 = fixed time */
  queued: number;
  scheduled_at: number;
  status: ScheduledPostStatus;
  threads_url: string | null;
  error: string | null;
  /** 串文: own follow-up comments (Threads), sent after the post one under the other */
  replies: string[];
  /** Which follow-up did not go out, if one failed (the post itself is up). */
  reply_error: string | null;
  /** Dcard only ('' elsewhere) */
  title: string;
  board: string;
  created_at: number;
  posted_at: number | null;
}

/** A calendar row: the post without its follow-up comments. */
export type CalendarPost = Omit<ScheduledPost, 'replies' | 'reply_error' | 'title' | 'board'>;

export function validatePostInput(input: { accountId: unknown; text: unknown; scheduledAt: unknown; platform?: Platform; mediaCount?: number; videoSeconds?: number; kind?: PostKind }): { accountId: number; text: string; scheduledAt: number | null } | { error: string } {
  const accountId = Number(input.accountId);
  if (!Number.isInteger(accountId) || accountId <= 0) return { error: '請選一個帳號' };
  const limits = PLATFORM_LIMITS[input.platform ?? 'threads'];
  const mediaCount = input.mediaCount ?? 0;
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (limits.needsVideo && !((input.videoSeconds ?? 0) > 0)) return { error: `${limits.label} 只能發影片` };
  if (limits.noVideo && (input.videoSeconds ?? 0) > 0) return { error: `${limits.label} 只能放圖片，不能放影片` };
  if (limits.needsImage && mediaCount === 0) return { error: `${limits.label} 一定要有圖片或影片` };
  if (!text && mediaCount === 0) return { error: '內容不能空白' };
  if ([...text].length > limits.maxText) return { error: `${limits.label} 一篇最多 ${limits.maxText} 字` };
  if ((input.videoSeconds ?? 0) > limits.maxVideoSec) return { error: `${limits.label} 影片最長 ${limits.maxVideoSec / 60} 分鐘` };
  if (mediaCount > limits.maxImages) return { error: `${limits.label} 一篇最多 ${limits.maxImages} 張圖` };
  if (input.kind === 'story' && mediaCount !== 1) return { error: '限時動態只能放一張圖或一支影片' };
  if (input.scheduledAt === null || input.scheduledAt === undefined || input.scheduledAt === '') return { accountId, text, scheduledAt: null };
  const scheduledAt = Number(input.scheduledAt);
  if (!Number.isFinite(scheduledAt)) return { error: '時間格式不對' };
  if (scheduledAt < Date.now() - 60_000) return { error: '排程時間已經過了' };
  return { accountId, text, scheduledAt };
}

// Every function taking ownerId only touches posts whose account belongs to that owner.
const ownedBy = (ownerId: string) => inArray(p.accountId, getOrm().select({ id: a.id }).from(a).where(eq(a.ownerId, ownerId)));
// Only a post that has not gone out can be changed.
const changeable = inArray(p.status, ['scheduled', 'failed', 'unknown']);
const changed = (result: { changes: number | bigint }) => Number(result.changes) > 0;

/** The columns a post list shows, named the way the pages and the API read them. */
const calendarFields = {
  id: p.id, account_id: p.accountId, username: a.username, platform: a.platform, text: p.text, media: p.media, kind: p.kind,
  queued: p.queued, scheduled_at: p.scheduledAt, status: p.status, threads_url: p.threadsUrl, error: p.error,
  created_at: p.createdAt, posted_at: p.postedAt,
};
// Same order as before the move, so the API's JSON does not change.
const { created_at, posted_at, ...beforeReplies } = calendarFields;
const postFields = { ...beforeReplies, replies: p.replies, reply_error: p.replyError, title: p.title, board: p.board, created_at, posted_at };

/** How long a stored video is (0 if unknown), so a words-only edit of a YouTube post still counts as "has a video". */
function videoLength(name: string | undefined): number {
  if (!name) return 0;
  return getOrm().select({ duration: mediaTable.duration }).from(mediaTable).where(eq(mediaTable.name, name)).get()?.duration ?? 0;
}

function queueInfo(id: number) {
  return getOrm().select({ account_id: p.accountId, queued: p.queued, scheduled_at: p.scheduledAt }).from(p).where(eq(p.id, id)).get();
}

export interface PostExtras { title: string; board: string }
const NO_EXTRAS: PostExtras = { title: '', board: '' };

export function createScheduledPost(ownerId: string, accountId: number, text: string, scheduledAt: number, media: string[] = [], kind: PostKind = 'post', queued = false, replies: string[] = [], extras: PostExtras = NO_EXTRAS): number {
  const orm = getOrm();
  const owned = orm.select({ platform: a.platform }).from(a).where(and(eq(a.id, accountId), eq(a.ownerId, ownerId))).get();
  if (!owned) throw new Error('找不到這個帳號');
  if (isScriptPlatform(owned.platform) && !(extras.title && extras.board)) throw new Error('Dcard 要填標題和看板，請用「發布貼文」一篇一篇排');
  const row = orm.insert(p).values({
    accountId, text, media, kind, queued: queued ? 1 : 0, replies, ...extras, scheduledAt, status: 'scheduled', createdAt: Date.now(),
  }).returning({ id: p.id }).get();
  return row.id;
}

/** Every waiting post (the 內容庫 keeps days of them lined up), then the latest `limit` finished ones. */
export function listScheduledPosts(ownerId: string, limit = 200): ScheduledPost[] {
  const pick = (which: SQL, max: number) => getOrm().select(postFields).from(p).innerJoin(a, eq(a.id, p.accountId))
    .where(and(which, eq(a.ownerId, ownerId))).orderBy(desc(p.scheduledAt)).limit(max).all();
  return [...pick(sql`${p.status} IN ('scheduled', 'publishing')`, 2000), ...pick(sql`${p.status} NOT IN ('scheduled', 'publishing', 'cancelled')`, limit)];
}

export function ownedPostInfo(ownerId: string, id: number): { platform: Platform; mediaCount: number; videoSeconds: number; kind: PostKind } | null {
  const row = getOrm().select({ media: p.media, kind: p.kind, platform: a.platform }).from(p).innerJoin(a, eq(a.id, p.accountId))
    .where(and(eq(p.id, id), eq(a.ownerId, ownerId))).get();
  if (!row) return null;
  return { platform: row.platform, mediaCount: row.media.length, videoSeconds: videoLength(splitMedia(row.media).video), kind: row.kind };
}

export function getOwnedPosts(ownerId: string, ids: number[]): { id: number; status: string; error: string | null; threads_url: string | null; scheduled_at: number }[] {
  if (ids.length === 0) return [];
  return getOrm().select({ id: p.id, status: p.status, error: p.error, threads_url: p.threadsUrl, scheduled_at: p.scheduledAt }).from(p)
    .where(and(inArray(p.id, ids), ownedBy(ownerId))).all();
}

/** Removes a post that has not gone out. Posted ones stay as history. */
export function cancelScheduledPost(ownerId: string, id: number): boolean {
  const row = queueInfo(id);
  const done = changed(getOrm().update(p).set({ status: 'cancelled' }).where(and(eq(p.id, id), changeable, ownedBy(ownerId))).run());
  // The ones behind it move up (每隔 N: into its slot).
  if (done && row?.queued) reflowQueue(row.account_id, Date.now(), row.scheduled_at);
  return done;
}

/** 刪掉已發出的貼文: on Threads first, and only when that worked, out of the lists here.
 *  Threads only: Instagram's API has no delete. */
export async function deletePublishedPost(ownerId: string, id: number, remove = deleteThreadsPost): Promise<{ ok: true } | { error: string }> {
  const row = getOrm().select({ accountId: p.accountId, threadsId: p.threadsId, platform: a.platform }).from(p)
    .innerJoin(a, eq(a.id, p.accountId))
    .where(and(eq(p.id, id), eq(p.status, 'posted'), eq(a.ownerId, ownerId))).get();
  if (!row) return { error: '找不到這篇，可能已經刪掉了' };
  if (row.platform !== 'threads' || !row.threadsId) return { error: 'IG、YouTube 和 Dcard 的貼文要到 App 裡刪' };
  const done = await remove(row.accountId, row.threadsId);
  if ('error' in done) return done;
  getOrm().update(p).set({ status: 'cancelled' }).where(eq(p.id, id)).run();
  logAudit('manual_post_deleted', `id=${id}`);
  return { ok: true };
}

/** 轉發 a post that did well (from 成效). Threads only, once: marked only after Threads took it. */
export async function repostPublishedPost(ownerId: string, id: number, send = repostThreadsPost): Promise<{ ok: true } | { error: string }> {
  const row = getOrm().select({ accountId: p.accountId, threadsId: p.threadsId, platform: a.platform, repostedAt: p.repostedAt }).from(p)
    .innerJoin(a, eq(a.id, p.accountId))
    .where(and(eq(p.id, id), eq(p.status, 'posted'), eq(a.ownerId, ownerId))).get();
  if (!row) return { error: '找不到這篇，可能已經刪掉了' };
  if (row.platform !== 'threads' || !row.threadsId) return { error: '只能轉發 Threads 的貼文' };
  if (row.repostedAt) return { error: '這篇已經轉發過了' };
  const done = await send(row.accountId, row.threadsId);
  if ('error' in done) return done;
  getOrm().update(p).set({ repostedAt: Date.now() }).where(eq(p.id, id)).run();
  logAudit('manual_post_reposted', `id=${id}`);
  return { ok: true };
}

/** 排程中「每隔 N 重排」: the account switches to 每隔 N (with its quiet hours) and every waiting post joins the line
 *  in the order they were written — the earliest time stays the start (or goes soon if that passed), the rest follow N apart.
 *  From now on 加入排程 appends N after the last one. */
export function respaceScheduledPosts(ownerId: string, accountId: number, gapMinutes: number, quietStart: number, quietEnd: number, now = Date.now()): number {
  const orm = getOrm();
  const owned = orm.update(a).set({ queueGap: gapMinutes, quietStart, quietEnd, updatedAt: now })
    .where(and(eq(a.id, accountId), eq(a.ownerId, ownerId))).run();
  if (!changed(owned)) return 0;
  orm.update(p).set({ queued: 1 }).where(and(eq(p.accountId, accountId), eq(p.status, 'scheduled'))).run();
  return reflowQueue(accountId, now, undefined, true);
}

/** Edit the words and/or the time. A queued post whose time is changed by hand leaves the queue, and the ones
 *  behind it move up into its slot. Same time = only the words changed, it keeps its place. */
export function updateScheduledPost(ownerId: string, id: number, text: string, scheduledAt: number, replies?: string[], media?: string[], extras?: PostExtras): boolean {
  const row = queueInfo(id);
  const leavesQueue = !!row?.queued && row.scheduled_at !== scheduledAt;
  const content = () => JSON.stringify(getOrm().select({ text: p.text, media: p.media, title: p.title, board: p.board }).from(p).where(eq(p.id, id)).get());
  const before = content();
  const done = changed(getOrm().update(p).set({
    text, scheduledAt, status: 'scheduled', error: null, queued: leavesQueue ? 0 : (row?.queued ?? 0),
    // left out = keep what the post has
    ...(replies ? { replies } : {}),
    ...(media ? { media } : {}),
    ...(extras ?? {}),
  }).where(and(eq(p.id, id), changeable, ownedBy(ownerId))).run());
  // Rewritten: whatever the browser script still reports is about the old words, so its claim ends here.
  if (done && content() !== before) getOrm().delete(scriptJobs).where(eq(scriptJobs.postId, id)).run();
  if (done && leavesQueue && row) reflowQueue(row.account_id, Date.now(), row.scheduled_at);
  return done;
}

/** 串文: the post is up, now its follow-ups. A failure is noted on the post (and pushed), the post stays. */
async function sendThreadReplies(id: number, accountId: number, rootId: string, replies: string[]): Promise<void> {
  if (replies.length === 0) return;
  const problem = await publishThreadsChain(accountId, rootId, replies).catch((error: unknown) => (error instanceof Error ? error.message : '留言發送出錯'));
  getOrm().update(p).set({ replyError: problem }).where(eq(p.id, id)).run();
  if (!problem) return;
  const owner = accountOwner(accountId);
  if (owner) void notifyOwner(owner, { title: '貼文發了，留言沒接完', body: problem.slice(0, 180) });
}

async function publishOne(id: number): Promise<void> {
  const orm = getOrm();
  const claimed = orm.update(p).set({ status: 'publishing', attemptedAt: Date.now(), publishSentAt: null })
    .where(and(eq(p.id, id), eq(p.status, 'scheduled'))).run();
  if (!changed(claimed)) return;
  const row = orm.select({ account_id: p.accountId, text: p.text, media: p.media, kind: p.kind, replies: p.replies }).from(p).where(eq(p.id, id)).get();
  if (!row) return;

  let outcome: PublishOutcome;
  try {
    outcome = await publishPost(row.account_id, row.text, row.media, row.kind,
      () => { orm.update(p).set({ publishSentAt: Date.now() }).where(eq(p.id, id)).run(); });
  } catch (error) {
    outcome = { posted: false, error: error instanceof Error ? error.message : '發文時出錯', uncertain: false };
  }

  if (outcome.posted) {
    orm.update(p).set({ status: 'posted', threadsId: outcome.threadsId, threadsUrl: outcome.url, postedAt: Date.now(), error: null }).where(eq(p.id, id)).run();
    logAudit('manual_post_published', `id=${id}`);
    await sendThreadReplies(id, row.account_id, outcome.threadsId, row.replies);
    return;
  }
  const status = outcome.uncertain ? 'unknown' : 'failed';
  orm.update(p).set({ status, error: outcome.error }).where(eq(p.id, id)).run();
  logAudit('manual_post_failed', `id=${id} ${status}`);
  const owner = accountOwner(row.account_id);
  if (owner) void notifyOwner(owner, { title: status === 'unknown' ? '不確定有沒有發出' : '發文失敗', body: outcome.error.slice(0, 180) });
}

/** Where to go check by hand, for a post whose send was cut off: the account's platform, by name. */
const platformName = sql<string>`(SELECT CASE platform WHEN 'instagram' THEN 'Instagram' WHEN 'youtube' THEN 'YouTube' ELSE 'Threads' END FROM threads_accounts WHERE id = scheduled_posts.account_id)`;

/** 腳本發文 accounts are never published from here: their browser script claims the post (lib/script-jobs.ts). */
const sentByServer = () => notInArray(p.accountId, getOrm().select({ id: a.id }).from(a).where(inArray(a.platform, [...SCRIPT_PLATFORMS])));

/** Publishes every scheduled post that is due. Safe to call often, even while an earlier pass is still running. */
export async function publishDuePosts(onlyId?: number): Promise<void> {
  expireScriptJobs();
  if (getSetting('kill_switch') === 'true') return;
  const orm = getOrm();
  // A crash or restart mid-publish leaves the row in 'publishing'. If the final publish request was never sent,
  // nothing went out: put it back to go again. If it was sent, we cannot know, so flag it instead of resending.
  // Sends cut off right after the final request: check the platform first (found → posted, long gone → again).
  await reconcileInterruptedPosts().catch(() => undefined);
  const stale = Date.now() - STALE_PUBLISHING_MS;
  const stuck = and(eq(p.status, 'publishing'), lt(p.attemptedAt, stale), sentByServer());
  orm.update(p).set({ status: 'scheduled' }).where(and(stuck, isNull(p.publishSentAt))).run();
  orm.update(p).set({ status: 'unknown', error: sql`'發文中途中斷，請到 ' || ${platformName} || ' 確認有沒有發出'` }).where(stuck).run();
  const due = onlyId !== undefined
    ? orm.select({ id: p.id }).from(p).where(and(eq(p.id, onlyId), eq(p.status, 'scheduled'), sentByServer())).all()
    : orm.select({ id: p.id }).from(p).where(and(eq(p.status, 'scheduled'), sql`${p.scheduledAt} <= ${Date.now()}`, sentByServer())).orderBy(asc(p.scheduledAt)).limit(20).all();
  // Posts are claimed one by one (status scheduled → publishing), so overlapping passes never send twice,
  // and a video Meta takes minutes to process does not hold up the others.
  await Promise.all(due.map(({ id }) => publishOne(id)));
}

/** Calendar view for the owner's own tools: every post (any status but cancelled) whose time falls in [from, to). */
export function listPostsInRange(ownerId: string, from: number, to: number, limit = 1000): CalendarPost[] {
  const when = sql`COALESCE(${p.postedAt}, ${p.scheduledAt})`;
  return getOrm().select(calendarFields).from(p).innerJoin(a, eq(a.id, p.accountId))
    .where(and(sql`${p.status} <> 'cancelled'`, eq(a.ownerId, ownerId), sql`${when} >= ${from}`, sql`${when} < ${to}`))
    .orderBy(when)
    .limit(limit)
    .all();
}

/** Move a not-yet-sent (or failed) post to a new time, keeping its text. "now" = due immediately. */
export function reschedulePost(ownerId: string, id: number, scheduledAt: number): boolean {
  return changed(getOrm().update(p).set({ scheduledAt, queued: 0, status: 'scheduled', error: null })
    .where(and(eq(p.id, id), inArray(p.status, ['scheduled', 'failed']), ownedBy(ownerId))).run());
}

/**
 * "Also post this to Threads / IG": the same text and media, right now, on the owner's account with the same
 * username on the other platform (Jeff connects both sides of each brand). Returns the new post id.
 * media: pictures/video added in the 也發到 dialog (already checked as the owner's), used instead of the post's own.
 */
export function crossPost(ownerId: string, postId: number, mediaOverride?: string[], textOverride?: string): { id: number; platform: Platform; username: string } | { error: string } {
  const orm = getOrm();
  const src = orm.select({ text: p.text, media: p.media, kind: p.kind, platform: a.platform, username: a.username }).from(p).innerJoin(a, eq(a.id, p.accountId))
    .where(and(eq(p.id, postId), eq(a.ownerId, ownerId))).get();
  if (!src) return { error: '找不到這篇' };
  if (src.kind === 'story') return { error: '限時動態不能轉發' };
  if (src.platform === 'youtube') return { error: 'YouTube 的片不能轉發' };
  if (isScriptPlatform(src.platform)) return { error: '這個平台的文不能轉發' };
  const other: Platform = src.platform === 'instagram' ? 'threads' : 'instagram';
  const target = orm.select({ id: a.id, username: a.username }).from(a)
    .where(and(eq(a.ownerId, ownerId), eq(a.platform, other), sql`lower(${a.username}) = lower(${src.username})`)).get();
  if (!target) return { error: `沒有連 ${other === 'threads' ? 'Threads' : 'IG'} 的 @${src.username}` };
  const media = mediaOverride?.length ? mediaOverride : src.media;
  const input = validatePostInput({ accountId: target.id, text: textOverride ?? src.text, scheduledAt: null, platform: other, mediaCount: media.length, videoSeconds: videoLength(splitMedia(media).video) });
  if ('error' in input) return { error: input.error };
  const id = createScheduledPost(ownerId, target.id, input.text, Date.now(), media);
  logAudit('manual_post_crossposted', `from=${postId} to=${id}`);
  return { id, platform: other, username: target.username };
}
