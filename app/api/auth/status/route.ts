import type { NextRequest } from 'next/server';
import { clearSession, getSettingsCached, isAuthed } from '@/lib/server/auth';
import { dataKey } from '@/lib/server/config';
import { json, route } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

/**
 * App boot. `?resume=1` is sent only by a tab that was already unlocked (sessionStorage),
 * so a fresh app launch always asks for the PIN even while the cookie is still valid.
 */
export const GET = route(
  async (req: NextRequest) => {
    const s = await getSettingsCached();
    const resume = req.nextUrl.searchParams.get('resume') === '1';
    const authed = !!s.pinHash && resume && (await isAuthed(req));
    const res = json({
      needsSetup: !s.pinHash,
      authed,
      key: authed ? dataKey().toString('base64') : undefined,
      lockedUntil: s.lockedUntil && s.lockedUntil > Date.now() ? s.lockedUntil : null,
      driver: getStore().kind,
    });
    return authed ? res : clearSession(req, res);
  },
  { auth: false },
);
