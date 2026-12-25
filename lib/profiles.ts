import { getDb } from './db';
import { getAccountToken } from './accounts';
import { INSTAGRAM_GRAPH } from './instagram-oauth';
import { fetchYouTubeChannel } from './youtube-oauth';

// Each account shows its real profile (picture + display name), read from the platform.
// Meta's picture URLs expire after a few days, so they are re-read daily and after every connect.
const THREADS_GRAPH = 'https://graph.threads.net/v1.0';

interface Profile { name: string; avatar: string }

function profileUrl(platform: string, token: string): string {
  const url = platform === 'instagram'
    ? new URL(`${INSTAGRAM_GRAPH}/me`)
    : new URL(`${THREADS_GRAPH}/me`);
  url.searchParams.set('fields', platform === 'instagram' ? 'username,name,profile_picture_url' : 'username,name,threads_profile_picture_url');
  url.searchParams.set('access_token', token);
  return url.toString();
}

async function readProfile(platform: string, token: string): Promise<Profile | null> {
  if (platform === 'youtube') {
    const channel = await fetchYouTubeChannel(token);
    return 'error' in channel ? null : { name: channel.title, avatar: channel.avatar };
  }
  try {
    const data = await (await fetch(profileUrl(platform, token), { signal: AbortSignal.timeout(15000) })).json() as Record<string, unknown>;
    const avatar = data.profile_picture_url ?? data.threads_profile_picture_url;
    return { name: typeof data.name === 'string' ? data.name : '', avatar: typeof avatar === 'string' ? avatar : '' };
  } catch {
    return null;
  }
}

export async function refreshProfile(accountId: number): Promise<void> {
  const access = await getAccountToken(accountId);
  if ('error' in access) return;
  const profile = await readProfile(access.platform, access.token);
  if (!profile) return;
  getDb().prepare('UPDATE threads_accounts SET display_name = ?, avatar_url = ? WHERE id = ?').run(profile.name, profile.avatar, accountId);
}

export async function refreshAllProfiles(): Promise<void> {
  const rows = getDb().prepare("SELECT id FROM threads_accounts WHERE platform IN ('threads', 'instagram', 'youtube')").all() as { id: number }[];
  for (const row of rows) await refreshProfile(row.id);
}
