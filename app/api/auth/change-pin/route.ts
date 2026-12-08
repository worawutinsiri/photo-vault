import type { NextRequest } from 'next/server';
import { hashPin, isPin, saveSettings, setSession, verifyPin } from '@/lib/server/auth';
import { HttpError, json, readJson, route } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

/** Change PIN. Bumps pinVersion, which signs out every other session. */
export const POST = route(async (req: NextRequest) => {
  const { current, next } = await readJson<{ current?: unknown; next?: unknown }>(req);
  if (!isPin(current) || !isPin(next)) throw new HttpError(400, 'invalid_pin');
  const s = await getStore().getSettings();
  if (!s.pinHash || !(await verifyPin(current, s.pinHash))) throw new HttpError(403, 'wrong_pin');
  const pinVersion = s.pinVersion + 1;
  await saveSettings({ pinHash: await hashPin(next), pinVersion, failedAttempts: 0, lockedUntil: null });
  return setSession(req, json({ ok: true }), pinVersion);
});
