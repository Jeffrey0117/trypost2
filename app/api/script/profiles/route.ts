import { NextRequest, NextResponse } from 'next/server';
import { guardOwner, sendResult } from '@/lib/api-guard';
import { addScriptAccount, createProfile, listProfiles, renewToken, revokeToken } from '@/lib/script-profiles';
import { isScriptPlatform } from '@/lib/script-platforms';

export async function GET(req: NextRequest) {
  const guard = guardOwner(req, false);
  if ('res' in guard) return guard.res;
  return NextResponse.json({ profiles: listProfiles(guard.owner) });
}

/** Body { action: 'create', name } | { action: 'renew' | 'revoke', id } | { action: 'account', platform, handle, profileId }.
 *  create and renew answer with the 連線碼, the only time it can be read. */
export async function POST(req: NextRequest) {
  const guard = guardOwner(req, true);
  if ('res' in guard) return guard.res;
  const body = await req.json().catch(() => null) as { action?: unknown; name?: unknown; id?: unknown; platform?: unknown; handle?: unknown; profileId?: unknown } | null;
  switch (body?.action) {
    case 'create': return sendResult(createProfile(guard.owner, body.name));
    case 'renew': return sendResult(renewToken(guard.owner, Number(body.id)));
    case 'revoke': return sendResult(revokeToken(guard.owner, Number(body.id)));
    case 'account':
      if (!isScriptPlatform(body.platform)) return sendResult({ error: '不認得這個平台' });
      return sendResult(addScriptAccount(guard.owner, body.platform, body.handle, Number(body.profileId)));
    default: return sendResult({ error: '不認得這個動作' });
  }
}
