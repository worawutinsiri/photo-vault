import { NextResponse, type NextRequest } from 'next/server';
import { isAuthed } from './auth';
import { configError } from './config';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // non-browser client; the SameSite=Strict cookie still guards sessions
  try {
    const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

type Params = Record<string, string | string[] | undefined>;
type Handler = (req: NextRequest, params: Params) => Promise<Response>;

/** Wraps a route handler with config check, same-origin check, auth and error mapping. */
export function route(fn: Handler, opts: { auth?: boolean; skipConfig?: boolean } = {}) {
  return async (req: NextRequest, ctx: { params?: Promise<Params> }) => {
    try {
      if (!opts.skipConfig) {
        const problem = configError();
        if (problem) throw new HttpError(503, 'not_configured', { detail: problem });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) {
        throw new HttpError(403, 'bad_origin');
      }
      if (opts.auth !== false && !(await isAuthed(req))) throw new HttpError(401, 'unauthorized');
      return await fn(req, (await ctx?.params) ?? {});
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
      const msg = String((e as Error)?.message ?? e);
      // Most common first-deploy mistakes → a readable setup hint instead of a bare 500.
      if (/could not find the table|relation .* does not exist|schema cache/i.test(msg)) {
        return json({ error: 'not_configured', detail: 'ยังไม่ได้รัน supabase/schema.sql ใน Supabase SQL Editor' }, 503);
      }
      if (/bucket not found/i.test(msg)) {
        return json({ error: 'not_configured', detail: 'ไม่พบ Storage bucket — รัน supabase/schema.sql หรือตรวจ SUPABASE_BUCKET' }, 503);
      }
      if (/invalid api key|jwt|invalid compact jws/i.test(msg)) {
        return json({ error: 'not_configured', detail: 'SUPABASE_SERVICE_ROLE_KEY ไม่ถูกต้อง' }, 503);
      }
      if (/permission denied/i.test(msg)) {
        return json(
          { error: 'not_configured', detail: 'Supabase ปฏิเสธสิทธิ์ — ตรวจว่า SUPABASE_SERVICE_ROLE_KEY เป็น secret key (sb_secret_…) ไม่ใช่ publishable / anon key แล้วรัน supabase/schema.sql ล่าสุดอีกครั้ง' },
          503,
        );
      }
      if (/invalid supabaseurl|fetch failed|enotfound|getaddrinfo|no route matched|invalid path/i.test(msg)) {
        return json(
          { error: 'not_configured', detail: 'เชื่อมต่อ Supabase ไม่ได้ — SUPABASE_URL ต้องเป็น https://<ref>.supabase.co (ไม่มี path ต่อท้าย) และโปรเจกต์ต้องไม่ถูก pause' },
          503,
        );
      }
      console.error('[api]', req.method, req.nextUrl.pathname, e);
      return json(
        { error: 'server_error', detail: process.env.NODE_ENV === 'production' ? undefined : String(e) },
        500,
      );
    }
  };
}

export async function readJson<T = Record<string, unknown>>(req: NextRequest): Promise<T> {
  try {
    const data = await req.json();
    if (!data || typeof data !== 'object') throw new Error();
    return data as T;
  } catch {
    throw new HttpError(400, 'bad_json');
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

export function uuidList(v: unknown, max = 500): string[] {
  if (!Array.isArray(v) || v.length === 0 || v.length > max || !v.every(isUuid)) {
    throw new HttpError(400, 'bad_ids');
  }
  return [...new Set(v as string[])];
}

/** Encrypted payloads are base64 text; cap the size so the DB stays lean. */
export function encText(v: unknown, max: number): string {
  if (typeof v !== 'string' || v.length === 0 || v.length > max || !/^[A-Za-z0-9+/=]+$/.test(v)) {
    throw new HttpError(400, 'bad_payload');
  }
  return v;
}
