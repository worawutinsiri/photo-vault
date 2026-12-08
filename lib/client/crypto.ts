/**
 * On-device AES-256-GCM. Every stored blob / text is:
 *   [1 byte version=1][12 byte IV][ciphertext + 16 byte tag]
 * The AAD binds each ciphertext to its owner (e.g. "<photoId>:t"), so blobs can't be swapped.
 */

let key: CryptoKey | null = null;
const te = new TextEncoder();
const td = new TextDecoder();

export async function setKey(b64: string) {
  key = await crypto.subtle.importKey('raw', b64ToBytes(b64) as BufferSource, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export function clearKey() {
  key = null;
}

function k(): CryptoKey {
  if (!key) throw new Error('locked');
  return key;
}

export async function encrypt(data: BufferSource, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, k(), data),
  );
  const out = new Uint8Array(13 + ct.length);
  out[0] = 1;
  out.set(iv, 1);
  out.set(ct, 13);
  return out;
}

export async function decrypt(buf: ArrayBuffer | Uint8Array, aad: string): Promise<ArrayBuffer> {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u[0] !== 1 || u.length < 29) throw new Error('bad_ciphertext');
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: u.subarray(1, 13) as BufferSource, additionalData: te.encode(aad) },
    k(),
    u.subarray(13) as BufferSource,
  );
}

export async function encryptText(text: string, aad: string): Promise<string> {
  return bytesToB64(await encrypt(te.encode(text), aad));
}

export async function decryptText(b64: string, aad: string): Promise<string> {
  return td.decode(await decrypt(b64ToBytes(b64), aad));
}

export function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000) as unknown as number[]);
  }
  return btoa(s);
}

export function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export const albumAad = (albumId: string) => `album:${albumId}`;
export const infoAad = (photoId: string) => `${photoId}:i`;
export const blobAad = (photoId: string, v: string) => `${photoId}:${v}`;
