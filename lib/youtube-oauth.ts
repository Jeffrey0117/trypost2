// YouTube: Google OAuth. Unlike Meta, Google gives a refresh token that does not expire on a timer, so the account
// stores the refresh token and every publish trades it for a fresh one-hour access token.
// Needs GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (an OAuth client of type "Web application" in Google Cloud).
const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
export const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';
const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];

export function getYouTubeAppConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function youtubeRedirectUri(): string {
  const origin = (process.env.APP_PUBLIC_URL || process.env.NEXTAUTH_URL || 'http://localhost:4000').replace(/\/$/, '');
  return process.env.YOUTUBE_OAUTH_REDIRECT_URI || `${origin}/api/auth/youtube/callback`;
}

export function buildYouTubeAuthorizeUrl(state: string): string | null {
  const config = getYouTubeAppConfig();
  if (!config) return null;
  const url = new URL(AUTHORIZE);
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', youtubeRedirectUri());
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', SCOPES.join(' '));
  url.searchParams.set('state', state);
  // offline + consent: Google only hands out a refresh token when asked like this.
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  return url.toString();
}

interface GoogleToken { access_token: string; refresh_token?: string; expires_in?: number }

async function tokenCall(params: Record<string, string>): Promise<GoogleToken | { error: string }> {
  const config = getYouTubeAppConfig();
  if (!config) return { error: '還沒設定 GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET' };
  try {
    const res = await fetch(TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...params }),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (!res.ok || typeof data.access_token !== 'string') {
      // invalid_grant = the person removed access in their Google account, or the refresh token was revoked
      return { error: data.error === 'invalid_grant' ? 'YouTube 授權失效了，請重新連線' : String(data.error_description || data.error || 'Google 登入失敗') };
    }
    return data as unknown as GoogleToken;
  } catch (error) {
    return { error: error instanceof Error ? error.message : '連不到 Google' };
  }
}

export const exchangeYouTubeCode = (code: string) => tokenCall({ code, grant_type: 'authorization_code', redirect_uri: youtubeRedirectUri() });
export const youtubeAccessToken = (refreshToken: string) => tokenCall({ refresh_token: refreshToken, grant_type: 'refresh_token' });

export interface YouTubeChannel { id: string; handle: string; title: string; avatar: string }

/** The signed-in person's own channel (an account with no channel yet gets an error). */
export async function fetchYouTubeChannel(accessToken: string): Promise<YouTubeChannel | { error: string }> {
  try {
    const res = await fetch(`${YOUTUBE_API}/channels?part=snippet&mine=true`, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15_000) });
    const data = await res.json().catch(() => ({})) as { items?: { id: string; snippet?: { title?: string; customUrl?: string; thumbnails?: Record<string, { url?: string }> } }[]; error?: { message?: string } };
    if (!res.ok) return { error: data.error?.message || '讀不到 YouTube 頻道' };
    const channel = data.items?.[0];
    if (!channel) return { error: '這個 Google 帳號還沒有 YouTube 頻道，先到 YouTube 建一個' };
    const s = channel.snippet ?? {};
    const thumbs = s.thumbnails ?? {};
    return {
      id: channel.id,
      handle: (s.customUrl || s.title || channel.id).replace(/^@/, ''),
      title: s.title || '',
      avatar: thumbs.medium?.url || thumbs.default?.url || '',
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : '連不到 YouTube' };
  }
}
