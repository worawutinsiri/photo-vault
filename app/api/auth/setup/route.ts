import type { NextRequest } from 'next/server';
import { getSettingsCached, hashPin, isPin, saveSettings, setSession } from '@/lib/server/auth';
import { dataKey } from '@/lib/server/config';
import { HttpError, json, readJson, route } from '@/lib/server/http';

/** First launch only: choose the 6-digit PIN. */
export const POST = route(
  async (req: NextRequest) => {
    const { pin } = await readJson<{ pin?: unknown }>(req);
    if (!isPin(pin)) throw new HttpError(400, 'invalid_pin');
    const s = await getSettingsCached();
    if (s.pinHash) throw new HttpError(409, 'already_setup');
    const pinVersion = s.pinVersion || 1;
    await saveSettings({ pinHash: await hashPin(pin), pinVersion, failedAttempts: 0, lockedUntil: null });
    return setSession(req, json({ key: dataKey().toString('base64') }), pinVersion);
  },
  { auth: false },
);
