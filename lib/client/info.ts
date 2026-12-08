/**
 * Per-photo "info" record, stored encrypted in the DB row:
 *   [ver=1][phW][phH][phW*phH*3 RGB][UTF-8 JSON meta]
 * Decrypted lazily (only for photos near the viewport) and memoised.
 */
import { bytesToB64, b64ToBytes, decrypt, encrypt, infoAad } from './crypto';
import { PH_SIZE } from './image';

export interface Meta {
  n: string; // file name
  t: string; // mime type
  s: number; // original size in bytes
  m: number; // lastModified
}

export interface Info extends Meta {
  ph: string; // placeholder data URL
}

const te = new TextEncoder();
const td = new TextDecoder();

export async function sealInfo(photoId: string, placeholder: Uint8Array, meta: Meta): Promise<string> {
  const json = te.encode(JSON.stringify(meta));
  const buf = new Uint8Array(3 + placeholder.length + json.length);
  buf[0] = 1;
  buf[1] = PH_SIZE;
  buf[2] = PH_SIZE;
  buf.set(placeholder, 3);
  buf.set(json, 3 + placeholder.length);
  return bytesToB64(await encrypt(buf, infoAad(photoId)));
}

let phCanvas: HTMLCanvasElement | null = null;

function placeholderUrl(w: number, h: number, rgb: Uint8Array): string {
  phCanvas ??= document.createElement('canvas');
  phCanvas.width = w;
  phCanvas.height = h;
  const ctx = phCanvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let i = 0, j = 0; j < rgb.length; i += 4, j += 3) {
    img.data[i] = rgb[j];
    img.data[i + 1] = rgb[j + 1];
    img.data[i + 2] = rgb[j + 2];
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return phCanvas.toDataURL('image/png');
}

function unpack(buf: ArrayBuffer): Info {
  const u = new Uint8Array(buf);
  const w = u[1];
  const h = u[2];
  const n = w * h * 3;
  const meta = JSON.parse(td.decode(u.subarray(3 + n))) as Meta;
  return { ...meta, ph: placeholderUrl(w, h, u.subarray(3, 3 + n)) };
}

const cache = new Map<string, Info>();
const pending = new Map<string, Promise<Info>>();

export const peekInfo = (id: string) => cache.get(id);

export function primeInfo(id: string, placeholder: Uint8Array, meta: Meta) {
  cache.set(id, { ...meta, ph: placeholderUrl(PH_SIZE, PH_SIZE, placeholder) });
}

export function getInfo(photo: { id: string; info: string }): Promise<Info> {
  const hit = cache.get(photo.id);
  if (hit) return Promise.resolve(hit);
  let p = pending.get(photo.id);
  if (!p) {
    p = decrypt(b64ToBytes(photo.info), infoAad(photo.id))
      .then((buf) => {
        const info = unpack(buf);
        cache.set(photo.id, info);
        return info;
      })
      .finally(() => pending.delete(photo.id));
    pending.set(photo.id, p);
  }
  return p;
}

export function clearInfo() {
  cache.clear();
  pending.clear();
}
