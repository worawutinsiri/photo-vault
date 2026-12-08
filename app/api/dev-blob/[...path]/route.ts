/** Local-driver blob endpoint (development only) — behaves like a Supabase signed URL. */
import fs from 'node:fs';
import path from 'node:path';
import type { NextRequest } from 'next/server';
import { isLocalDriver } from '@/lib/server/config';
import { HttpError, json, route } from '@/lib/server/http';
import { localBlobFile, verifyLocal } from '@/lib/server/store/local';

const MAX = 52 * 1024 * 1024;

function check(req: NextRequest, params: Record<string, string | string[] | undefined>) {
  if (!isLocalDriver() || process.env.VERCEL) throw new HttpError(404, 'not_found');
  const parts = Array.isArray(params.path) ? params.path : [];
  const blobPath = parts.join('/');
  const exp = Number(req.nextUrl.searchParams.get('e'));
  const sig = req.nextUrl.searchParams.get('s') ?? '';
  if (!verifyLocal(req.method, blobPath, exp, sig)) throw new HttpError(403, 'bad_signature');
  return localBlobFile(blobPath);
}

export const GET = route(
  async (req, params) => {
    const file = check(req, params);
    if (!fs.existsSync(file)) throw new HttpError(404, 'not_found');
    return new Response(fs.readFileSync(file), {
      headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, max-age=3600' },
    });
  },
  { auth: false },
);

export const PUT = route(
  async (req, params) => {
    const file = check(req, params);
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.length > MAX) throw new HttpError(413, 'too_large');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, buf);
    return json({ ok: true });
  },
  { auth: false },
);
