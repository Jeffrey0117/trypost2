import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';

// Machine-to-machine access for the owner's own tools (AutoReel on any machine): they hand over a finished
// video/images + caption and trypost2 publishes through the official API. No UI; the key lives in .env.
//   INTEGRATION_KEY   = long random secret, also put in each tool's .env
//   INTEGRATION_OWNER = the LetMeUse user id whose accounts the key may post to

export function integrationOwner(req: NextRequest): string | null {
  const key = process.env.INTEGRATION_KEY || '';
  const owner = process.env.INTEGRATION_OWNER || '';
  if (key.length < 32 || !owner) return null; // off unless configured properly
  const given = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(given);
  const b = Buffer.from(key);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return owner;
}
