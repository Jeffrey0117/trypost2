import { isMeta, PLATFORM_NAME, type Account, type Post, type SendJob } from './dashboard-context';

// "Also post to Threads / IG": the same-name account on the other platform (server: lib/manual-posts.ts crossPost).
export function counterpartOf(accounts: Account[] | null, accountId: number): Account | undefined {
  const src = accounts?.find(a => a.id === accountId);
  if (!src || !isMeta(src.platform)) return undefined;
  return accounts?.find(a => isMeta(a.platform) && a.platform !== src.platform && a.username.toLowerCase() === src.username.toLowerCase());
}

export const crossLabel = (target: Account) => `也發到 ${PLATFORM_NAME[target.platform] === 'Instagram' ? 'IG' : 'Threads'}`;

export const jobKind = (post: Pick<Post, 'media'>): SendJob['kind'] =>
  post.media.some(m => m.endsWith('.mp4')) ? 'video' : post.media.length ? 'image' : 'text';

export async function requestCrossPost(postId: number, media: string[] = [], text?: string): Promise<{ id: number } | { error: string }> {
  const res = await fetch('/api/compose/crosspost', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: postId, media, text }) }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  if (!res?.ok || !data.id) return { error: data.error || '沒發出去' };
  return { id: Number(data.id) };
}

/** A fresh progress-popup job (time taken here, outside render). */
export const newJob = (ids: number[], kind: SendJob['kind']): SendJob => ({ ids, kind, startedAt: Date.now() });
