/**
 * Turns a picked photo into the three renditions we store (all encrypted later):
 *  - preview : long edge ≤ 2048px  → full-screen viewer
 *  - thumb   : short edge ≤ 400px  → grid (object-fit: cover), viewer placeholder
 *  - ph      : 6×6 RGB of the centre square → instant blurred placeholder (lives in the DB row)
 * The original file bytes are kept untouched for export.
 */

export const PREVIEW_MAX = 2048;
const THUMB_SHORT = 400;
const THUMB_LONG_MAX = 1000;
export const PH_SIZE = 6;

export interface Processed {
  width: number; // original (orientation-corrected) size
  height: number;
  pw: number; // preview size
  ph: number;
  thumb: Blob;
  preview: Blob;
  placeholder: Uint8Array; // PH_SIZE*PH_SIZE*3 RGB
}

let webp: boolean | null = null;
function outputType(): string {
  if (webp === null) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    webp = c.toDataURL('image/webp').startsWith('data:image/webp');
  }
  return webp ? 'image/webp' : 'image/jpeg';
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { alpha: false })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { c, ctx };
}

function release(c: HTMLCanvasElement) {
  // iOS keeps canvas memory around until the backing store is shrunk.
  c.width = c.height = 0;
}

function toBlob(c: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), type, quality),
  );
}

async function decodeImage(file: Blob): Promise<{ img: HTMLImageElement; url: string }> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('เปิดไฟล์รูปนี้ไม่ได้ (ไม่รองรับรูปแบบไฟล์)');
  }
  return { img, url };
}

export async function processImage(file: Blob): Promise<Processed> {
  const { img, url } = await decodeImage(file);
  try {
    // <img> applies EXIF orientation, so natural size is already upright.
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (!width || !height) throw new Error('ขนาดรูปไม่ถูกต้อง');
    const type = outputType();

    const ps = Math.min(1, PREVIEW_MAX / Math.max(width, height));
    const pw = Math.max(1, Math.round(width * ps));
    const ph = Math.max(1, Math.round(height * ps));
    const P = canvas(pw, ph);
    P.ctx.fillStyle = '#000';
    P.ctx.fillRect(0, 0, pw, ph);
    P.ctx.drawImage(img, 0, 0, pw, ph);

    // Step down from the preview (not the original) — faster and smoother on iOS.
    const ts = Math.min(1, THUMB_SHORT / Math.min(pw, ph), THUMB_LONG_MAX / Math.max(pw, ph));
    const tw = Math.max(1, Math.round(pw * ts));
    const th = Math.max(1, Math.round(ph * ts));
    const T = canvas(tw, th);
    T.ctx.drawImage(P.c, 0, 0, tw, th);

    const side = Math.min(tw, th);
    const H = canvas(PH_SIZE, PH_SIZE);
    H.ctx.drawImage(T.c, (tw - side) / 2, (th - side) / 2, side, side, 0, 0, PH_SIZE, PH_SIZE);
    const rgba = H.ctx.getImageData(0, 0, PH_SIZE, PH_SIZE).data;
    const placeholder = new Uint8Array(PH_SIZE * PH_SIZE * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
      placeholder[j] = rgba[i];
      placeholder[j + 1] = rgba[i + 1];
      placeholder[j + 2] = rgba[i + 2];
    }

    const [preview, thumb] = await Promise.all([toBlob(P.c, type, 0.84), toBlob(T.c, type, 0.8)]);
    release(P.c);
    release(T.c);
    release(H.c);
    return { width, height, pw, ph, thumb, preview, placeholder };
  } finally {
    URL.revokeObjectURL(url);
    img.src = '';
  }
}

/** Preview rendition size for a stored photo (matches processImage). */
export function previewSize(w: number, h: number) {
  const s = Math.min(1, PREVIEW_MAX / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

export function sniffMime(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif';
  if (b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return 'image/heic';
  return 'application/octet-stream';
}
