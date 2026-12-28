import crypto from 'node:crypto';
import { and, asc, eq, inArray, lt, lte, sql } from 'drizzle-orm';
import { getOrm, getSetting, logAudit } from './db';
import { accountOwner, notifyOwner } from './push';
import { scheduledPosts as p, scriptAccounts as sa, scriptJobs as j, threadsAccounts as a } from './schema';
import { splitMedia } from './post-media';
import { articleUrl, type ScriptPlatform } from './script-platforms';

// 腳本發文的工作. A due post waits as 'scheduled' until its browser profile claims it. Once claimed it never goes back
// in line by itself: it ends as posted, failed (nothing was sent) or unknown (go and look), and only the owner re-sends.
export const LEASE_MS = 5 * 60_000;
const MAX_REASON = 300;
const STAGES = ['filling', 'ready', 'sending', 'posted', 'stopped'] as const;
type Stage = typeof STAGES[number];

export interface ScriptJob { postId: number; claim: string; platform: ScriptPlatform; username: string; title: string; board: string; text: string; images: string[] }

const tell = (accountId: number, title: string, body: string) => {
  const owner = accountOwner(accountId);
  if (owner) void notifyOwner(owner, { title, body: body.slice(0, 180) });
};

/** Claimed jobs nobody has heard from: 待確認. Never re-queued. Returns how many. */
export function expireScriptJobs(now = Date.now()): number {
  const orm = getOrm();
  const lost = orm.select({ id: p.id, accountId: p.accountId, sentAt: p.publishSentAt }).from(p).innerJoin(j, eq(j.postId, p.id))
    .where(and(eq(p.status, 'publishing'), lt(j.beatAt, now - LEASE_MS))).all();
  for (const row of lost) {
    const error = row.sentAt ? '按了發佈之後斷線，請到 Dcard 確認有沒有發出' : '瀏覽器領走之後斷線（還沒按發佈），請到 Dcard 確認有沒有發出';
    orm.update(p).set({ status: 'unknown', error }).where(and(eq(p.id, row.id), eq(p.status, 'publishing'))).run();
    logAudit('script_job_lost', `id=${row.id}`);
    tell(row.accountId, '不確定有沒有發出', error);
  }
  return lost.length;
}

const dueFor = (profileId: number, platform: ScriptPlatform, now: number) => and(
  eq(p.status, 'scheduled'), lte(p.scheduledAt, now), eq(a.platform, platform),
  inArray(p.accountId, getOrm().select({ id: sa.accountId }).from(sa).where(eq(sa.profileId, profileId))),
);

export const scriptPaused = () => getSetting('kill_switch') === 'true';

export function countWaiting(profileId: number, platform: ScriptPlatform, now = Date.now()): number {
  return getOrm().select({ n: sql<number>`COUNT(*)`.mapWith(Number) }).from(p).innerJoin(a, eq(a.id, p.accountId)).where(dueFor(profileId, platform, now)).get()?.n ?? 0;
}

/** The oldest due post of this profile's account, now held by the caller. null = nothing to do, or 急停. */
export function claimJob(profileId: number, platform: ScriptPlatform, now = Date.now()): ScriptJob | null {
  expireScriptJobs(now);
  if (scriptPaused()) return null;
  const orm = getOrm();
  const row = orm.select({ id: p.id, text: p.text, title: p.title, board: p.board, media: p.media, username: a.username })
    .from(p).innerJoin(a, eq(a.id, p.accountId)).where(dueFor(profileId, platform, now)).orderBy(asc(p.scheduledAt), asc(p.id)).limit(1).get();
  if (!row) return null;
  const claim = crypto.randomBytes(18).toString('base64url');
  const held = { profileId, claim, stage: 'claimed', claimedAt: now, beatAt: now };
  // Both or neither: a post marked 'publishing' without a job would never expire.
  const taken = orm.transaction(tx => {
    const hit = tx.update(p).set({ status: 'publishing', attemptedAt: now, publishSentAt: null, error: null }).where(and(eq(p.id, row.id), eq(p.status, 'scheduled'))).run();
    if (Number(hit.changes) === 0) return false;
    tx.insert(j).values({ postId: row.id, ...held }).onConflictDoUpdate({ target: j.postId, set: held }).run();
    return true;
  });
  if (!taken) return null;
  logAudit('script_job_claimed', `id=${row.id} profile=${profileId}`);
  return { postId: row.id, claim, platform, username: row.username, title: row.title, board: row.board, text: row.text, images: splitMedia(row.media).images };
}

const isStage = (v: unknown): v is Stage => (STAGES as readonly unknown[]).includes(v);

/** What the script says happened. The claim must be the post's latest one. */
export function reportJob(profileId: number, body: { postId?: unknown; claim?: unknown; stage?: unknown; url?: unknown; reason?: unknown }, now = Date.now()): { ok: { status: string } } | { error: string } {
  const { stage } = body;
  if (!isStage(stage) || !Number.isInteger(body.postId) || typeof body.claim !== 'string') return { error: '回報格式不對' };
  const id = body.postId as number;
  const orm = getOrm();
  const row = orm.select({ status: p.status, sentAt: p.publishSentAt, accountId: p.accountId, platform: a.platform }).from(p)
    .innerJoin(j, eq(j.postId, p.id)).innerJoin(a, eq(a.id, p.accountId))
    .where(and(eq(p.id, id), eq(j.claim, body.claim), eq(j.profileId, profileId))).get();
  if (!row) return { error: '這份工作已經不是你的了' };
  if (row.status === 'posted') return { ok: { status: 'posted' } };

  if (stage === 'posted') {
    const article = articleUrl(row.platform as ScriptPlatform, body.url);
    if (!article) return { error: '這不是文章網址' };
    // Also when it was given up on, put back in line or dropped meanwhile: it IS out, and must not go out twice.
    orm.update(p).set({ status: 'posted', threadsId: article.id, threadsUrl: article.url, postedAt: now, error: null }).where(eq(p.id, id)).run();
    orm.update(j).set({ stage, beatAt: now }).where(eq(j.postId, id)).run();
    logAudit('manual_post_published', `id=${id} by script`);
    return { ok: { status: 'posted' } };
  }
  // 'unknown' = it went quiet and is back; anything else means the owner moved on (re-sent, edited, dropped).
  if (row.status !== 'publishing' && row.status !== 'unknown') return { error: '這篇已經在 PooPi 改過或取消了' };

  if (stage === 'stopped') {
    const reason = (typeof body.reason === 'string' ? body.reason.trim() : '').slice(0, MAX_REASON) || '腳本停下來了';
    const status = row.sentAt ? 'unknown' : 'failed';
    const error = row.sentAt ? `按了發佈之後停下：${reason}。請到 Dcard 確認有沒有發出` : reason;
    orm.update(p).set({ status, error }).where(eq(p.id, id)).run();
    orm.update(j).set({ stage, beatAt: now }).where(eq(j.postId, id)).run();
    logAudit('manual_post_failed', `id=${id} ${status} by script`);
    tell(row.accountId, status === 'unknown' ? '不確定有沒有發出' : '發文停下來了', error);
    return { ok: { status } };
  }
  orm.update(p).set({ status: 'publishing', error: null, ...(stage === 'sending' && !row.sentAt ? { publishSentAt: now } : {}) }).where(eq(p.id, id)).run();
  orm.update(j).set({ stage, beatAt: now }).where(eq(j.postId, id)).run();
  return { ok: { status: 'publishing' } };
}

