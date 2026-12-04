import { createLetMeUseVerifier } from 'jwks-verify-kit';

type Verifier = ReturnType<typeof createLetMeUseVerifier>;
let verifier: Verifier | null = null;

function getVerifier(): Verifier {
  if (verifier) return verifier;
  const appId = process.env.LETMEUSE_APP_ID;
  if (!appId) throw new Error('.env 還沒設 LETMEUSE_APP_ID');
  verifier = createLetMeUseVerifier({
    appId,
    baseUrl: process.env.LETMEUSE_BASE_URL || 'https://letmeuse.isnowfriend.com',
    onError: (e: Error) => console.warn('[jwks]', e.message),
    onReject: (r: { reason: string }) => console.warn('[jwks] token rejected:', r.reason),
  });
  return verifier;
}

export interface LetMeUseClaims { sub: string; email?: string; name?: string; role?: string }

/** Verifies a LetMeUse access token (ES256 via JWKS, app-bound, unexpired). Returns null when it is not valid. */
export async function verifyLetMeUseToken(token: string | null): Promise<LetMeUseClaims | null> {
  if (!token) return null;
  const claims = await getVerifier().verifyAsync(token) as Record<string, unknown> | null;
  if (!claims || typeof claims.sub !== 'string' || !claims.sub) return null;
  return {
    sub: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : undefined,
    name: typeof claims.name === 'string' ? claims.name : undefined,
    role: typeof claims.role === 'string' ? claims.role : undefined,
  };
}
