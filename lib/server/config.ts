import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.join(process.cwd(), '.data');

/** No Supabase configured → use the local file driver (development only). */
export function isLocalDriver(): boolean {
  return !process.env.SUPABASE_URL;
}

/** Returns a human readable problem with the deployment config, or null when OK. */
export function configError(): string | null {
  if (isLocalDriver() && process.env.VERCEL) {
    return 'ยังไม่ได้ตั้งค่า SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY ใน Vercel';
  }
  if (!isLocalDriver() && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return 'ยังไม่ได้ตั้งค่า SUPABASE_SERVICE_ROLE_KEY';
  }
  try {
    masterKey();
  } catch (e) {
    return (e as Error).message;
  }
  return null;
}

let master: Buffer | null = null;

export function masterKey(): Buffer {
  if (master) return master;
  const raw = process.env.VAULT_MASTER_KEY?.trim();
  if (raw) {
    const key = /^[0-9a-f]{64,}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
    if (key.length < 32) {
      throw new Error('VAULT_MASTER_KEY ต้องยาวอย่างน้อย 32 bytes (สร้างด้วย: npm run gen-key)');
    }
    master = key;
    return key;
  }
  // A real deployment must pin its key explicitly — a generated one would orphan the data.
  if (!isLocalDriver() || process.env.VERCEL) {
    throw new Error('ยังไม่ได้ตั้งค่า VAULT_MASTER_KEY (สร้างด้วย: npm run gen-key)');
  }
  const file = path.join(DATA_DIR, 'master.key');
  if (fs.existsSync(file)) {
    master = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
  } else {
    master = crypto.randomBytes(32);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(file, master.toString('base64'));
  }
  return master;
}

function derive(info: string): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', masterKey(), 'photo-vault', info, 32));
}

let dek: Buffer | null = null;
let sk: Buffer | null = null;

/** AES-256-GCM key handed to the unlocked client; photos are encrypted/decrypted on-device. */
export const dataKey = () => (dek ??= derive('dek-v1'));
/** HMAC key for session tokens and local signed URLs. */
export const signingKey = () => (sk ??= derive('session-v1'));
