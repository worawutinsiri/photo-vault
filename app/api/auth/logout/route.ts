import type { NextRequest } from 'next/server';
import { clearSession } from '@/lib/server/auth';
import { json, route } from '@/lib/server/http';

export const POST = route(async (req: NextRequest) => clearSession(req, json({ ok: true })), {
  auth: false,
  skipConfig: true,
});
