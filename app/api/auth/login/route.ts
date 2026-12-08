import type { NextRequest } from 'next/server';
import {
  FREE_ATTEMPTS,
  isPin,
  lockoutMs,
  saveSettings,
  setSession,
  verifyPin,
} from '@/lib/server/auth';
import { dataKey } from '@/lib/server/config';
import { HttpError, json, readJson, route } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const POST = route(
  async (req: NextRequest) => {
    const { pin } = await readJson<{ pin?: unknown }>(req);
    if (!isPin(pin)) throw new HttpError(400, 'invalid_pin');

    // Always read fresh: the attempt counter must not come from a stale cache.
    const s = await getStore().getSettings();
    if (!s.pinHash) throw new HttpError(409, 'needs_setup');

    const now = Date.now();
    if (s.lockedUntil && s.lockedUntil > now) {
      throw new HttpError(429, 'locked', { lockedUntil: s.lockedUntil });
    }

    if (!(await verifyPin(pin, s.pinHash))) {
      const failed = s.failedAttempts + 1;
      const wait = lockoutMs(failed);
      const lockedUntil = wait ? now + wait : null;
      await saveSettings({ failedAttempts: failed, lockedUntil });
      if (lockedUntil) throw new HttpError(429, 'locked', { lockedUntil });
      throw new HttpError(403, 'wrong_pin', { remaining: FREE_ATTEMPTS - failed });
    }

    if (s.failedAttempts || s.lockedUntil) await saveSettings({ failedAttempts: 0, lockedUntil: null });
    return setSession(req, json({ key: dataKey().toString('base64') }), s.pinVersion);
  },
  { auth: false },
);
