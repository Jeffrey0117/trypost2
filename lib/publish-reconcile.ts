import { getDb, logAudit } from './db';
import { getAccountToken, type AccountToken } from './accounts';
import { INSTAGRAM_GRAPH } from './instagram-oauth';
import { splitThreadsTopic } from './threads-topic';
import { withoutSpoilerMarks } from './threads-spoiler';

// A restart (a deploy) can cut a send off right after the final publish request went out: the post is up, but we never
// stored the answer and the row hangs in 'publishing'. Instead of guessing, look at the account's newest posts:
//  - found (same text, made after the attempt)  → mark it posted with its link;
//  - still not there well after the request      → it did not go out: put it back in line to go again.
// YouTube is left to the 30-minute 'unknown' rule (listing a channel's uploads costs quota).
const THREADS_GRAPH = 'https://graph.threads.net/v1.0';
const CHECK_AFTER_MS = 2 * 60_000;
const GIVE_UP_AFTER_MS = 10 * 60_000;
const CLOCK_SLACK_MS = 60_000;

interface Found { id: string; url: string }
interface Recent { id: string; text: string; at: number; url: string }

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const prefix = (s: string) => [...norm(s)].slice(0, 30).join('');

async function recentPosts(account: AccountToken): Promise<Recent[] | null> {
  const ig = account.platform === 'instagram';
  const url = new URL(`${ig ? INSTAGRAM_GRAPH : THREADS_GRAPH}/${account.userId}/${ig ? 'media' : 'threads'}`);
  url.searchParams.set('fields', ig ? 'id,caption,timestamp,permalink' : 'id,text,timestamp,permalink');
  url.searchParams.set('limit', '10');
  url.searchParams.set('access_token', account.token);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const data = await res.json() as { data?: { id: string; text?: string; caption?: string; timestamp?: string; permalink?: string }[] };
    // Meta writes "+0000"; make it ISO so it parses everywhere.
    return (data.data ?? []).map(p => ({
      id: p.id, text: p.text ?? p.caption ?? '', url: p.permalink ?? '',
      at: Date.parse((p.timestamp ?? '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2')),
    }));
  } catch {
    return null;
  }
}

/** Pure: the newest post made after `since` whose text starts like ours (Threads drops a trailing topic tag line). */
export function matchPublished(recent: Recent[], text: string, since: number, platform: string): Found | null {
  const ours = prefix(withoutSpoilerMarks(platform === 'threads' ? splitThreadsTopic(text).text : text));
  const hit = recent.find(p => p.at >= since - CLOCK_SLACK_MS && (ours === '' || prefix(p.text) === ours));
  return hit ? { id: hit.id, url: hit.url } : null;
}

export async function reconcileInterruptedPosts(now = Date.now()): Promise<void> {
  const db = getDb();
  const rows = db.prepare(`SELECT p.id, p.account_id, p.text, p.attempted_at, p.publish_sent_at, a.platform FROM scheduled_posts p
    JOIN threads_accounts a ON a.id = p.account_id
    WHERE p.status = 'publishing' AND p.publish_sent_at IS NOT NULL AND p.publish_sent_at < ? AND a.platform IN ('threads', 'instagram')`)
    .all(now - CHECK_AFTER_MS) as { id: number; account_id: number; text: string; attempted_at: number; publish_sent_at: number; platform: string }[];
  for (const row of rows) {
    const account = await getAccountToken(row.account_id);
    if ('error' in account) continue;
    const recent = await recentPosts(account);
    if (!recent) continue;
    const found = matchPublished(recent, row.text, row.attempted_at, row.platform);
    if (found) {
      db.prepare("UPDATE scheduled_posts SET status = 'posted', threads_id = ?, threads_url = ?, posted_at = ?, error = NULL WHERE id = ? AND status = 'publishing'")
        .run(found.id, found.url || null, now, row.id);
      logAudit('manual_post_reconciled', `id=${row.id} found on ${row.platform}`);
    } else if (row.publish_sent_at < now - GIVE_UP_AFTER_MS) {
      db.prepare("UPDATE scheduled_posts SET status = 'scheduled', publish_sent_at = NULL WHERE id = ? AND status = 'publishing'").run(row.id);
      logAudit('manual_post_reconciled', `id=${row.id} not on ${row.platform}, sending again`);
    }
  }
}
