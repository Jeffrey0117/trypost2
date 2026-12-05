// Instagram API with Instagram Login (professional accounts, no Facebook page needed).
// Credentials come from the Meta app: Instagram > API setup with Instagram login > Instagram app ID / secret.
export const INSTAGRAM_GRAPH = 'https://graph.instagram.com/v23.0';
// comments + messages power auto-reply (public reply to a comment, and a private reply to the commenter).
const SCOPES = (process.env.INSTAGRAM_SCOPES || 'instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments,instagram_business_manage_messages,instagram_business_manage_insights')
  .split(',').map(s => s.trim()).filter(Boolean);

function publicOrigin(): string {
  return (process.env.APP_PUBLIC_URL || process.env.NEXTAUTH_URL || 'http://localhost:4000').replace(/\/$/, '');
}

export function getInstagramAppConfig(): { appId: string; appSecret: string; redirectUri: string } | null {
  const appId = process.env.INSTAGRAM_APP_ID;
  const appSecret = process.env.INSTAGRAM_APP_SECRET;
  if (!appId || !appSecret) return null;
  return { appId, appSecret, redirectUri: instagramRedirectUri() };
}

export function instagramRedirectUri(): string {
  return process.env.INSTAGRAM_OAUTH_REDIRECT_URI || `${publicOrigin()}/api/auth/instagram/callback`;
}

export function buildInstagramAuthorizeUrl(state: string): string | null {
  const config = getInstagramAppConfig();
  if (!config) return null;
  const params = new URLSearchParams({
    client_id: config.appId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(','),
    state,
  });
  return `https://www.instagram.com/oauth/authorize?${params.toString()}`;
}

export interface InstagramTokenResult { access_token: string; expires_in?: number }

function errorText(data: Record<string, unknown>): string | null {
  const nested = data.error as { message?: string } | string | undefined;
  if (typeof nested === 'object' && nested?.message) return nested.message;
  if (typeof data.error_message === 'string') return data.error_message;
  if (typeof nested === 'string') return nested;
  return null;
}

export async function exchangeInstagramCode(code: string): Promise<{ access_token: string } | { error: string }> {
  const config = getInstagramAppConfig();
  if (!config) return { error: '還沒設定 Instagram App 金鑰' };
  const body = new URLSearchParams({
    client_id: config.appId,
    client_secret: config.appSecret,
    grant_type: 'authorization_code',
    redirect_uri: config.redirectUri,
    code,
  });
  try {
    const res = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const raw = await res.json() as Record<string, unknown>;
    // Older responses wrap the result in data[0].
    const data = Array.isArray(raw.data) ? raw.data[0] as Record<string, unknown> : raw;
    const problem = errorText(raw);
    if (problem || typeof data.access_token !== 'string') return { error: problem || 'Instagram 沒給權杖' };
    return { access_token: data.access_token };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Instagram 權杖交換失敗' };
  }
}

async function tokenRequest(url: URL): Promise<InstagramTokenResult | { error: string }> {
  try {
    const data = await (await fetch(url.toString())).json() as Record<string, unknown>;
    const problem = errorText(data);
    if (problem || typeof data.access_token !== 'string') return { error: problem || 'Instagram 沒給權杖' };
    return { access_token: data.access_token, expires_in: typeof data.expires_in === 'number' ? data.expires_in : undefined };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Instagram 權杖交換失敗' };
  }
}

/** Short-lived (1 hour) → long-lived (60 days). */
export async function exchangeInstagramLongLived(accessToken: string): Promise<InstagramTokenResult | { error: string }> {
  const config = getInstagramAppConfig();
  if (!config) return { error: '還沒設定 Instagram App 金鑰' };
  const url = new URL('https://graph.instagram.com/access_token');
  url.searchParams.set('grant_type', 'ig_exchange_token');
  url.searchParams.set('client_secret', config.appSecret);
  url.searchParams.set('access_token', accessToken);
  return tokenRequest(url);
}

export async function refreshInstagramToken(accessToken: string): Promise<InstagramTokenResult | { error: string }> {
  const url = new URL('https://graph.instagram.com/refresh_access_token');
  url.searchParams.set('grant_type', 'ig_refresh_token');
  url.searchParams.set('access_token', accessToken);
  return tokenRequest(url);
}

export async function fetchInstagramProfile(accessToken: string): Promise<{ userId: string; username: string } | { error: string }> {
  try {
    const url = new URL(`${INSTAGRAM_GRAPH}/me`);
    url.searchParams.set('fields', 'user_id,username');
    url.searchParams.set('access_token', accessToken);
    const data = await (await fetch(url.toString())).json() as Record<string, unknown>;
    const userId = data.user_id ?? data.id;
    if ((typeof userId !== 'string' && typeof userId !== 'number') || typeof data.username !== 'string') {
      return { error: errorText(data) || '讀不到 Instagram 帳號資料（要是專業帳號：商業或創作者）' };
    }
    return { userId: String(userId), username: data.username };
  } catch (error) {
    return { error: error instanceof Error ? error.message : '讀不到 Instagram 帳號資料' };
  }
}
