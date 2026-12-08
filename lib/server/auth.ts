import crypto from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { signingKey } from './config';
import { getStore, type Settings } from './store';

export const SESSION_COOKIE = 'pv_s';
export const SESSION_TTL_SEC = 12 * 3600;

/** Wrong PINs allowed before a timed lock-out starts (it then doubles each time, max 30 min). */
export const FREE_ATTEMPTS = 5;

export const isPin = (v: unknown): v is string => typeof v === 'string' && /^\d{6}$/.test(v);

// ---------- PIN hashing (scrypt) ----------------------------------------

const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function scrypt(pin: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    crypto.scrypt(pin, salt, 32, SCRYPT, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPin(pin: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(pin, salt);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const [alg, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const got = await scrypt(pin, Buffer.from(salt, 'base64'));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

export function lockoutMs(failedAttempts: number): number {
  if (failedAttempts < FREE_ATTEMPTS) return 0;
  return Math.min(30_000 * 2 ** (failedAttempts - FREE_ATTEMPTS), 30 * 60_000);
}

// ---------- session token (HMAC) -----------------------------------------

function sign(payload: string): string {
  return crypto.createHmac('sha256', signingKey()).update(payload).digest('base64url');
}

export function makeToken(pinVersion: number): string {
  const payload = Buffer.from(
    JSON.stringify({ v: pinVersion, exp: Date.now() + SESSION_TTL_SEC * 1000 }),
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readToken(token: string | undefined): { v: number; exp: number } | null {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const want = Buffer.from(sign(payload));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof data.v === 'number' && typeof data.exp === 'number' && data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

// Settings are read on every authed request (PIN version check) — cache briefly per instance.
let settingsCache: { at: number; value: Settings } | null = null;

export async function getSettingsCached(): Promise<Settings> {
  if (settingsCache && Date.now() - settingsCache.at < 15_000) return settingsCache.value;
  const value = await getStore().getSettings();
  settingsCache = { at: Date.now(), value };
  return value;
}

export async function saveSettings(patch: Partial<Settings>) {
  settingsCache = null;
  await getStore().saveSettings(patch);
}

export async function isAuthed(req: NextRequest): Promise<boolean> {
  const tok = readToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!tok) return false;
  const s = await getSettingsCached();
  return !!s.pinHash && tok.v === s.pinVersion;
}

function isHttps(req: NextRequest): boolean {
  const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '');
  return proto.split(',')[0].trim() === 'https';
}

export function setSession(req: NextRequest, res: NextResponse, pinVersion: number) {
  res.cookies.set(SESSION_COOKIE, makeToken(pinVersion), {
    httpOnly: true,
    secure: isHttps(req),
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_TTL_SEC,
  });
  return res;
}

export function clearSession(req: NextRequest, res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    secure: isHttps(req),
    sameSite: 'strict',
    path: '/',
    maxAge: 0,
  });
  return res;
}
