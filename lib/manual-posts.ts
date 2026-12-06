import { getDb, getSetting, logAudit } from './db';
import { accountOwner, notifyOwner } from './push';
import { publishPost, publishThreadsChain, type PublishOutcome } from './meta-publish';

import type { Platform } from './accounts';
import { splitMedia, type PostKind } from './post-media';
import { reflowQueue } from './slots';
import { parseReplies } from './post-replies';
import { reconcileInterruptedPosts } from './publish-reconcile';

// What each platform accepts in one post.
// YouTube takes only a video (the first line becomes its title, the whole text its description); a vertical one
// under 3 minutes shows as a Short. An image next to the video (the IG cover) is simply not sent.
export const PLATFORM_LIMITS: Record<Platform, { label: string; maxText: number; maxImages: number; needsImage: boolean; needsVideo?: boolean; maxVideoSec: number }> = {
  threads: { label: 'Threads', maxText: 500, maxImages: 20, needsImage: false, maxVideoSec: 5 * 60 },
  instagram: { label: 'Instagram', maxText: 2200, maxImages: 10, needsImage: true, maxVideoSec: 15 * 60 },
  youtube: { label: 'YouTube', maxText: 5000, maxImages: 2, needsImage: true, needsVideo: true, maxVideoSec: 15 * 60 },
};
// Videos can take Meta several minutes to process, so give a publish attempt plenty of time before calling it stuck.
const STALE_PUBLISHING_MS = 30 * 60 * 1000;

export type ScheduledPostStatus = 'scheduled' | 'publishing' | 'posted' | 'failed' | 'unknown' | 'cancelled';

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
  created_at: number;
  posted_at: number | null;
}

export function validatePostInput(input: { accountId: unknown; text: unknown; scheduledAt: unknown; platform?: Platform; mediaCount?: number; videoSeconds?: number; kind?: PostKind }): { accountId: number; text: string; scheduledAt: number | null } | { error: string } {
  const accountId = Number(input.accountId);
  if (!Number.isInteger(accountId) || accountId <= 0) return { error: '請選一個帳號' };
  const limits = PLATFORM_LIMITS[input.platform ?? 'threads'];
  const mediaCount = input.mediaCount ?? 0;
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (limits.needsVideo && !((input.videoSeconds ?? 0) > 0)) return { error: `${limits.label} 只能發影片` };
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
const OWNED = 'account_id IN (SELECT id FROM threads_accounts WHERE owner_id = ?)';

export function createScheduledPost(ownerId: string, accountId: number, text: string, scheduledAt: number, media: string[] = [], kind: PostKind = 'post', queued = false, replies: string[] = []): number {
  const db = getDb();
  const owned = db.prepare('SELECT 1 FROM threads_accounts WHERE id = ? AND owner_id = ?').get(accountId, ownerId);
  if (!owned) throw new Error('找不到這個帳號');
  const result = db.prepare('INSERT INTO scheduled_posts (account_id, text, media, kind, queued, replies, scheduled_at, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(accountId, text, JSON.stringify(media), kind, queued ? 1 : 0, JSON.stringify(replies), scheduledAt, 'scheduled', Date.now());
  return Number(result.lastInsertRowid);
}

export function listScheduledPosts(ownerId: string, limit = 200): ScheduledPost[] {
  const rows = getDb().prepare(`
    SELECT p.id, p.account_id, a.username, a.platform, p.text, p.media, p.kind, p.queued, p.scheduled_at, p.status, p.threads_url, p.error, p.replies, p.reply_error, p.created_at, p.posted_at
    FROM scheduled_posts p JOIN threads_accounts a ON a.id = p.account_id
    WHERE p.status <> 'cancelled' AND a.owner_id = ?
    ORDER BY CASE WHEN p.status IN ('scheduled', 'publishing') THEN 0 ELSE 1 END, p.scheduled_at DESC
    LIMIT ?
  `).all(ownerId, limit) as unknown as (Omit<ScheduledPost, 'media' | 'replies'> & { media: string; replies: string })[];
  return rows.map(row => ({ ...row, media: parseMedia(row.media), replies: parseReplies(row.replies) }));
}

function parseMedia(value: string | null): string[] {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function ownedPostInfo(ownerId: string, id: number): { platform: Platform; mediaCount: number; videoSeconds: number; kind: PostKind } | null {
  const db = getDb();
  const row = db.prepare(`SELECT p.media, p.kind, a.platform FROM scheduled_posts p JOIN threads_accounts a ON a.id = p.account_id WHERE p.id = ? AND a.owner_id = ?`)
    .get(id, ownerId) as { media: string; kind: PostKind; platform: Platform } | undefined;
  if (!row) return null;
  const media = parseMedia(row.media);
  const video = splitMedia(media).video;
  // the stored video's length, so a words-only edit of a YouTube post still counts as "has a video"
  const videoSeconds = video ? (db.prepare('SELECT duration FROM media WHERE name = ?').get(video) as { duration: number | null } | undefined)?.duration ?? 0 : 0;
  return { platform: row.platform, mediaCount: media.length, videoSeconds, kind: row.kind };
}

export function getOwnedPosts(ownerId: string, ids: number[]): { id: number; status: string; error: string | null; threads_url: string | null; scheduled_at: number }[] {
  if (ids.length === 0) return [];
  return getDb().prepare(`SELECT id, status, error, threads_url, scheduled_at FROM scheduled_posts WHERE id IN (${ids.map(() => '?').join(',')}) AND ${OWNED}`)
    .all(...ids, ownerId) as unknown as { id: number; status: string; error: string | null; threads_url: string | null; scheduled_at: number }[];
}

/** Removes a post that has not gone out. Posted ones stay as history. */
export function cancelScheduledPost(ownerId: string, id: number): boolean {
  const db = getDb();
  const row = db.prepare('SELECT account_id, queued, scheduled_at FROM scheduled_posts WHERE id = ?').get(id) as { account_id: number; queued: number; scheduled_at: number } | undefined;
  const result = db.prepare(`UPDATE scheduled_posts SET status = 'cancelled' WHERE id = ? AND status IN ('scheduled', 'failed', 'unknown') AND ${OWNED}`).run(id, ownerId);
  // The ones behind it move up (每隔 N: into its slot).
  if (result.changes > 0 && row?.queued) reflowQueue(row.account_id, Date.now(), row.scheduled_at);
  return result.changes > 0;
}

/** 排程中「每隔 N 重排」: the account switches to 每隔 N (with its quiet hours) and every waiting post joins the line
 *  in the order they were written — the earliest time stays the start (or goes soon if that passed), the rest follow N apart.
 *  From now on 加入排程 appends N after the last one. */
export function respaceScheduledPosts(ownerId: string, accountId: number, gapMinutes: number, quietStart: number, quietEnd: number, now = Date.now()): number {
  const db = getDb();
  const owned = db.prepare('UPDATE threads_accounts SET queue_gap = ?, quiet_start = ?, quiet_end = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
    .run(gapMinutes, quietStart, quietEnd, now, accountId, ownerId);
  if (owned.changes === 0) return 0;
  db.prepare("UPDATE scheduled_posts SET queued = 1 WHERE account_id = ? AND status = 'scheduled'").run(accountId);
  return reflowQueue(accountId, now, undefined, true);
}

/** Edit the words and/or the time. A queued post whose time is changed by hand leaves the queue, and the ones
 *  behind it move up into its slot. Same time = only the words changed, it keeps its place. */
export function updateScheduledPost(ownerId: string, id: number, text: string, scheduledAt: number, replies?: string[], media?: string[]): boolean {
  const db = getDb();
  const row = db.prepare('SELECT account_id, queued, scheduled_at FROM scheduled_posts WHERE id = ?').get(id) as { account_id: number; queued: number; scheduled_at: number } | undefined;
  const leavesQueue = !!row?.queued && row.scheduled_at !== scheduledAt;
  const result = db.prepare(`UPDATE scheduled_posts SET text = ?, scheduled_at = ?, status = 'scheduled', error = NULL, queued = ? WHERE id = ? AND status IN ('scheduled', 'failed', 'unknown') AND ${OWNED}`)
    .run(text, scheduledAt, leavesQueue ? 0 : (row?.queued ?? 0), id, ownerId);
  if (result.changes > 0 && replies) db.prepare('UPDATE scheduled_posts SET replies = ? WHERE id = ?').run(JSON.stringify(replies), id);
  if (result.changes > 0 && media) db.prepare('UPDATE scheduled_posts SET media = ? WHERE id = ?').run(JSON.stringify(media), id);
  if (result.changes > 0 && leavesQueue && row) reflowQueue(row.account_id, Date.now(), row.scheduled_at);
  return result.changes > 0;
}

/** 串文: the post is up, now its follow-ups. A failure is noted on the post (and pushed), the post stays. */
async function sendThreadReplies(id: number, accountId: number, rootId: string, replies: string[]): Promise<void> {
  if (replies.length === 0) return;
  const problem = await publishThreadsChain(accountId, rootId, replies).catch((error: unknown) => (error instanceof Error ? error.message : '留言發送出錯'));
  getDb().prepare('UPDATE scheduled_posts SET reply_error = ? WHERE id = ?').run(problem, id);
  if (!problem) return;
  const owner = accountOwner(accountId);
  if (owner) void notifyOwner(owner, { title: '貼文發了，留言沒接完', body: problem.slice(0, 180) });
}

async function publishOne(id: number): Promise<void> {
  const db = getDb();
  const claimed = db.prepare("UPDATE scheduled_posts SET status = 'publishing', attempted_at = ?, publish_sent_at = NULL WHERE id = ? AND status = 'scheduled'").run(Date.now(), id);
  if (claimed.changes === 0) return;
  const row = db.prepare('SELECT account_id, text, media, kind, replies FROM scheduled_posts WHERE id = ?').get(id) as { account_id: number; text: string; media: string; kind: PostKind; replies: string };

  let outcome: PublishOutcome;
  try {
    outcome = await publishPost(row.account_id, row.text, parseMedia(row.media), row.kind,
      () => { db.prepare('UPDATE scheduled_posts SET publish_sent_at = ? WHERE id = ?').run(Date.now(), id); });
  } catch (error) {
    outcome = { posted: false, error: error instanceof Error ? error.message : '發文時出錯', uncertain: false };
  }

  if (outcome.posted) {
    db.prepare("UPDATE scheduled_posts SET status = 'posted', threads_id = ?, threads_url = ?, posted_at = ?, error = NULL WHERE id = ?")
      .run(outcome.threadsId, outcome.url, Date.now(), id);
    logAudit('manual_post_published', `id=${id}`);
    await sendThreadReplies(id, row.account_id, outcome.threadsId, parseReplies(row.replies));
    return;
  }
  const status = outcome.uncertain ? 'unknown' : 'failed';
  db.prepare('UPDATE scheduled_posts SET status = ?, error = ? WHERE id = ?').run(status, outcome.error, id);
  logAudit('manual_post_failed', `id=${id} ${status}`);
  const owner = accountOwner(row.account_id);
  if (owner) void notifyOwner(owner, { title: status === 'unknown' ? '不確定有沒有發出' : '發文失敗', body: outcome.error.slice(0, 180) });
}


/** Publishes every scheduled post that is due. Safe to call often, even while an earlier pass is still running. */
export async function publishDuePosts(onlyId?: number): Promise<void> {
  if (getSetting('kill_switch') === 'true') return;
  const db = getDb();
  {
    // A crash or restart mid-publish leaves the row in 'publishing'. If the final publish request was never sent,
    // nothing went out: put it back to go again. If it was sent, we cannot know, so flag it instead of resending.
    // Sends cut off right after the final request: check the platform first (found → posted, long gone → again).
    await reconcileInterruptedPosts().catch(() => undefined);
    const stale = Date.now() - STALE_PUBLISHING_MS;
    db.prepare("UPDATE scheduled_posts SET status = 'scheduled' WHERE status = 'publishing' AND attempted_at < ? AND publish_sent_at IS NULL").run(stale);
    db.prepare(`UPDATE scheduled_posts SET status = 'unknown', error = '發文中途中斷，請到 ' || (SELECT CASE platform WHEN 'instagram' THEN 'Instagram' WHEN 'youtube' THEN 'YouTube' ELSE 'Threads' END FROM threads_accounts WHERE id = scheduled_posts.account_id) || ' 確認有沒有發出'
      WHERE status = 'publishing' AND attempted_at < ?`).run(stale);
    const due = onlyId !== undefined
      ? db.prepare("SELECT id FROM scheduled_posts WHERE id = ? AND status = 'scheduled'").all(onlyId) as { id: number }[]
      : db.prepare("SELECT id FROM scheduled_posts WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at LIMIT 20").all(Date.now()) as { id: number }[];
    // Posts are claimed one by one (status scheduled → publishing), so overlapping passes never send twice,
    // and a video Meta takes minutes to process does not hold up the others.
    await Promise.all(due.map(({ id }) => publishOne(id)));
  }
}

/** Calendar view for the owner's own tools: every post (any status but cancelled) whose time falls in [from, to). */
export function listPostsInRange(ownerId: string, from: number, to: number, limit = 1000): ScheduledPost[] {
  const rows = getDb().prepare(`
    SELECT p.id, p.account_id, a.username, a.platform, p.text, p.media, p.kind, p.queued, p.scheduled_at, p.status, p.threads_url, p.error, p.created_at, p.posted_at
    FROM scheduled_posts p JOIN threads_accounts a ON a.id = p.account_id
    WHERE p.status <> 'cancelled' AND a.owner_id = ? AND COALESCE(p.posted_at, p.scheduled_at) >= ? AND COALESCE(p.posted_at, p.scheduled_at) < ?
    ORDER BY COALESCE(p.posted_at, p.scheduled_at)
    LIMIT ?
  `).all(ownerId, from, to, limit) as unknown as (Omit<ScheduledPost, 'media'> & { media: string })[];
  return rows.map(row => ({ ...row, media: parseMedia(row.media) }));
}

/** Move a not-yet-sent (or failed) post to a new time, keeping its text. "now" = due immediately. */
export function reschedulePost(ownerId: string, id: number, scheduledAt: number): boolean {
  const result = getDb().prepare(`UPDATE scheduled_posts SET scheduled_at = ?, queued = 0, status = 'scheduled', error = NULL WHERE id = ? AND status IN ('scheduled', 'failed') AND ${OWNED}`)
    .run(scheduledAt, id, ownerId);
  return result.changes > 0;
}

/**
 * "Also post this to Threads / IG": the same text and media, right now, on the owner's account with the same
 * username on the other platform (Jeff connects both sides of each brand). Returns the new post id.
 */
/** media: pictures/video added in the 也發到 dialog (already checked as the owner's), used instead of the post's own. */
export function crossPost(ownerId: string, postId: number, mediaOverride?: string[], textOverride?: string): { id: number; platform: Platform; username: string } | { error: string } {
  const db = getDb();
  const src = db.prepare(`SELECT p.text, p.media, p.kind, a.platform, a.username FROM scheduled_posts p JOIN threads_accounts a ON a.id = p.account_id
    WHERE p.id = ? AND a.owner_id = ?`).get(postId, ownerId) as { text: string; media: string; kind: PostKind; platform: Platform; username: string } | undefined;
  if (!src) return { error: '找不到這篇' };
  if (src.kind === 'story') return { error: '限時動態不能轉發' };
  if (src.platform === 'youtube') return { error: 'YouTube 的片不能轉發' };
  const other: Platform = src.platform === 'instagram' ? 'threads' : 'instagram';
  const target = db.prepare('SELECT id, username FROM threads_accounts WHERE owner_id = ? AND platform = ? AND lower(username) = lower(?)')
    .get(ownerId, other, src.username) as { id: number; username: string } | undefined;
  if (!target) return { error: `沒有連 ${other === 'threads' ? 'Threads' : 'IG'} 的 @${src.username}` };
  const media = mediaOverride?.length ? mediaOverride : parseMedia(src.media);
  const videoName = splitMedia(media).video;
  const video = videoName ? (db.prepare('SELECT duration FROM media WHERE name = ?').get(videoName) as { duration: number | null } | undefined)?.duration ?? 0 : 0;
  const input = validatePostInput({ accountId: target.id, text: textOverride ?? src.text, scheduledAt: null, platform: other, mediaCount: media.length, videoSeconds: video });
  if ('error' in input) return { error: input.error };
  const id = createScheduledPost(ownerId, target.id, input.text, Date.now(), media);
  logAudit('manual_post_crossposted', `from=${postId} to=${id}`);
  return { id, platform: other, username: target.username };
}
