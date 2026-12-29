import { splitThreadsTopic } from './threads-topic';
import { splitSpoilers, withoutSpoilerMarks } from './threads-spoiler';
import { getAccountToken, type AccountToken } from './accounts';
import { INSTAGRAM_GRAPH } from './instagram-oauth';
import { instagramSafeImage, publicMediaUrl, storyImage } from './media';
import { splitMedia, type PostKind } from './post-media';
import { publishYouTube } from './youtube-publish';

// Both platforms publish the same way: create container(s) → wait until Meta has processed them → publish → read permalink.
const THREADS_GRAPH = 'https://graph.threads.net/v1.0';
const CONTAINER_POLL_MS = Number(process.env.PUBLISH_POLL_MS || 3000);
const CONTAINER_TIMEOUT_MS = 90_000;
// Meta transcodes videos itself; a minute-long Reel can take several minutes.
const VIDEO_TIMEOUT_MS = 15 * 60_000;

export type PublishOutcome = { posted: true; threadsId: string; url: string } | { posted: false; error: string; uncertain: boolean };
type Result = { id: string } | { error: string };

interface Platform {
  label: string;
  graph: string;
  createPath: string;
  publishPath: string;
  statusFields: string;
  readStatus: (data: Record<string, unknown>) => string | undefined;
  fallbackUrl: (account: AccountToken, id: string) => string;
}

const THREADS: Platform = {
  label: 'Threads',
  graph: THREADS_GRAPH,
  createPath: 'threads',
  publishPath: 'threads_publish',
  statusFields: 'status,error_message',
  readStatus: data => data.status as string | undefined,
  fallbackUrl: (account, id) => `https://www.threads.net/@${account.username}/post/${id}`,
};

const INSTAGRAM: Platform = {
  label: 'Instagram',
  graph: INSTAGRAM_GRAPH,
  createPath: 'media',
  publishPath: 'media_publish',
  statusFields: 'status_code,status',
  readStatus: data => data.status_code as string | undefined,
  fallbackUrl: account => `https://www.instagram.com/${account.username}/`,
};

async function graphCall(url: URL, method: 'GET' | 'POST'): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url.toString(), { method });
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  return { ok: res.ok, data };
}

function apiError(data: Record<string, unknown>, fallback: string): string {
  const err = data.error as { message?: string; error_user_msg?: string } | undefined;
  return err?.error_user_msg || err?.message || fallback;
}

async function createContainer(p: Platform, account: AccountToken, params: Record<string, string>): Promise<Result> {
  const url = new URL(`${p.graph}/${account.userId}/${p.createPath}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set('access_token', account.token);
  const created = await graphCall(url, 'POST');
  if (!created.ok || typeof created.data.id !== 'string') return { error: apiError(created.data, `${p.label} 建立貼文失敗`) };
  return { id: created.data.id };
}

/** Image containers are processed asynchronously; publishing before FINISHED fails. */
async function waitUntilReady(p: Platform, containerId: string, token: string, timeoutMs = CONTAINER_TIMEOUT_MS): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const url = new URL(`${p.graph}/${containerId}`);
    url.searchParams.set('fields', p.statusFields);
    url.searchParams.set('access_token', token);
    const { data } = await graphCall(url, 'GET');
    const status = p.readStatus(data);
    if (status === 'FINISHED') return null;
    if (status === 'ERROR' || status === 'EXPIRED') return `${p.label} 處理失敗：${String(data.error_message || data.status || status)}`;
    await new Promise(resolve => setTimeout(resolve, CONTAINER_POLL_MS));
  }
  return `${p.label} 處理太久，請稍後重新發`;
}

async function createReady(p: Platform, account: AccountToken, params: Record<string, string>, timeoutMs?: number): Promise<Result> {
  const created = await createContainer(p, account, params);
  if ('error' in created) return created;
  const problem = await waitUntilReady(p, created.id, account.token, timeoutMs);
  return problem ? { error: problem } : created;
}

async function carousel(p: Platform, account: AccountToken, imageUrls: string[], caption: Record<string, string>): Promise<Result> {
  const children: string[] = [];
  for (const imageUrl of imageUrls) {
    const child = await createReady(p, account, { media_type: 'IMAGE', image_url: imageUrl, is_carousel_item: 'true' });
    if ('error' in child) return child;
    children.push(child.id);
  }
  return createReady(p, account, { media_type: 'CAROUSEL', children: children.join(','), ...caption });
}

/** ||hidden|| parts go out covered. */
function threadsText(marked: string): Record<string, string> {
  const { text, entities } = splitSpoilers(marked);
  return { ...(text ? { text } : {}), ...(entities.length ? { text_entities: JSON.stringify(entities) } : {}) };
}

async function threadsContainer(account: AccountToken, fullText: string, media: string[]): Promise<Result> {
  // A lone #tag on the last line goes out as the post's topic tag (the chip), not as text.
  const { text, topicTag } = splitThreadsTopic(fullText);
  const caption: Record<string, string> = { ...threadsText(text), ...(topicTag ? { topic_tag: topicTag } : {}) };
  // Text too: a link in it makes Threads fetch a preview first, and publishing before that says the container doesn't exist.
  if (media.length === 0) return createReady(THREADS, account, { media_type: 'TEXT', ...caption });
  // A video's extra image is its IG cover; Threads has no cover, so only the video goes.
  const { video } = splitMedia(media);
  if (video) return createReady(THREADS, account, { media_type: 'VIDEO', video_url: publicMediaUrl(video), ...caption }, VIDEO_TIMEOUT_MS);
  const urls = media.map(publicMediaUrl);
  if (urls.length === 1) return createReady(THREADS, account, { media_type: 'IMAGE', image_url: urls[0], ...caption });
  return carousel(THREADS, account, urls, caption);
}

async function instagramStory(account: AccountToken, media: string[]): Promise<Result> {
  // Stories take one image or one video and no caption (Meta has no text field for them).
  const { video, images } = splitMedia(media);
  if (video) return createReady(INSTAGRAM, account, { media_type: 'STORIES', video_url: publicMediaUrl(video) }, VIDEO_TIMEOUT_MS);
  if (!images[0]) return { error: '限時動態要一張圖或一支影片' };
  return createReady(INSTAGRAM, account, { media_type: 'STORIES', image_url: publicMediaUrl(await storyImage(images[0])) });
}

async function instagramContainer(account: AccountToken, text: string, media: string[], kind: PostKind): Promise<Result> {
  if (media.length === 0) return { error: 'Instagram 一定要有圖片或影片' };
  if (kind === 'story') return instagramStory(account, media);
  const caption: Record<string, string> = text ? { caption: text } : {};
  // A video goes out as a Reel and also shows on the profile grid; an image next to it is the cover.
  const { video, cover } = splitMedia(media);
  if (video) {
    const coverUrl: Record<string, string> = cover ? { cover_url: publicMediaUrl(await instagramSafeImage(cover)) } : {};
    return createReady(INSTAGRAM, account, { media_type: 'REELS', video_url: publicMediaUrl(video), share_to_feed: 'true', ...coverUrl, ...caption }, VIDEO_TIMEOUT_MS);
  }
  const urls: string[] = [];
  for (const name of media) urls.push(publicMediaUrl(await instagramSafeImage(name)));
  if (urls.length === 1) return createReady(INSTAGRAM, account, { image_url: urls[0], ...caption });
  return carousel(INSTAGRAM, account, urls, caption);
}

async function publishContainer(p: Platform, account: AccountToken, creationId: string, onCommit?: () => void): Promise<PublishOutcome> {
  onCommit?.();
  const publish = new URL(`${p.graph}/${account.userId}/${p.publishPath}`);
  publish.searchParams.set('creation_id', creationId);
  publish.searchParams.set('access_token', account.token);
  let published: { ok: boolean; data: Record<string, unknown> };
  try {
    published = await graphCall(publish, 'POST');
  } catch (error) {
    // Meta may have accepted the publish before the connection dropped; never resend blindly.
    return { posted: false, error: error instanceof Error ? error.message : '連線中斷', uncertain: true };
  }
  if (!published.ok || typeof published.data.id !== 'string') return { posted: false, error: apiError(published.data, `${p.label} 發佈失敗`), uncertain: false };

  const postId = published.data.id;
  const fallbackUrl = p.fallbackUrl(account, postId);
  try {
    const verify = new URL(`${p.graph}/${postId}`);
    verify.searchParams.set('fields', 'permalink');
    verify.searchParams.set('access_token', account.token);
    const read = await graphCall(verify, 'GET');
    return { posted: true, threadsId: postId, url: typeof read.data.permalink === 'string' ? read.data.permalink : fallbackUrl };
  } catch {
    return { posted: true, threadsId: postId, url: fallbackUrl };
  }
}

/** onCommit runs right before the one request that makes the post public; until then, a crash can safely be retried. */
export async function publishPost(accountId: number, text: string, media: string[], kind: PostKind = 'post', onCommit?: () => void): Promise<PublishOutcome> {
  const account = await getAccountToken(accountId);
  if ('error' in account) return { posted: false, error: account.error, uncertain: false };
  if (account.platform === 'youtube') return publishYouTube(account, withoutSpoilerMarks(text), media, onCommit);
  const p = account.platform === 'instagram' ? INSTAGRAM : THREADS;
  const created = account.platform === 'instagram'
    ? await instagramContainer(account, withoutSpoilerMarks(text), media, kind)
    : await threadsContainer(account, text, media);
  if ('error' in created) return { posted: false, error: created.error, uncertain: false };
  return publishContainer(p, account, created.id, onCommit);
}

const REPLY_PAUSE_MS = 3000;

/** 串文: after a Threads post goes out, its follow-ups go one under the other (each a reply to the one before).
 *  Stops at the first failure and says which one; the post itself stays up. Returns null when all went out. */
export async function publishThreadsChain(accountId: number, rootId: string, replies: string[], pause = REPLY_PAUSE_MS): Promise<string | null> {
  if (replies.length === 0) return null;
  const account = await getAccountToken(accountId);
  if ('error' in account) return account.error;
  if (account.platform !== 'threads') return null;
  let parent = rootId;
  for (const [i, text] of replies.entries()) {
    if (pause) await new Promise(resolve => setTimeout(resolve, pause));
    const created = await createReady(THREADS, account, { media_type: 'TEXT', ...threadsText(text), reply_to_id: parent })
      .catch((error: unknown) => ({ error: error instanceof Error ? error.message : '連線中斷' }));
    if ('error' in created) return `第 ${i + 1} 則留言沒發出去：${created.error}`;
    const out = await publishContainer(THREADS, account, created.id);
    if (!out.posted) return `第 ${i + 1} 則留言沒發出去：${out.error}`;
    parent = out.threadsId;
  }
  return null;
}

/** Delete a published Threads post. The account's token needs the threads_delete permission (IG has no delete). */
export async function deleteThreadsPost(accountId: number, threadsId: string): Promise<{ ok: true } | { error: string }> {
  const account = await getAccountToken(accountId);
  if ('error' in account) return account;
  const url = new URL(`${THREADS_GRAPH}/${encodeURIComponent(threadsId)}`);
  url.searchParams.set('access_token', account.token);
  const res = await fetch(url.toString(), { method: 'DELETE' }).catch(() => null);
  if (!res) return { error: '連不到 Threads，等一下再試' };
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (res.ok && data.success !== false) return { ok: true };
  const err = data.error as { code?: number; message?: string } | undefined;
  // already deleted by hand on Threads: nothing left to do there
  if (/does not exist/i.test(err?.message || '')) return { ok: true };
  if (err?.code === 10 || err?.code === 200) return { error: '這個帳號還沒給刪文的權限，到帳號頁重新連結 Threads 之後再刪' };
  return { error: apiError(data, 'Threads 沒刪成功') };
}

/** 轉發 one of the account's own Threads posts (the API only lets the owner repost it). */
export async function repostThreadsPost(accountId: number, threadsId: string): Promise<{ ok: true } | { error: string }> {
  const account = await getAccountToken(accountId);
  if ('error' in account) return account;
  const url = new URL(`${THREADS_GRAPH}/${encodeURIComponent(threadsId)}/repost`);
  url.searchParams.set('access_token', account.token);
  const res = await fetch(url.toString(), { method: 'POST' }).catch(() => null);
  if (!res) return { error: '連不到 Threads，等一下再試' };
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (res.ok && data.id) return { ok: true };
  return { error: apiError(data, 'Threads 沒轉發成功') };
}
