import { api } from './api';
import { blobAad, encrypt } from './crypto';
import { sniffMime, type Processed } from './image';
import { primeInfo, sealInfo, type Meta } from './info';
import { primePlain, putCipher } from './media';
import type { Photo } from './store';

export const MAX_FILE_BYTES = 50 * 1024 * 1024; // Supabase free-tier per-file limit

/** Uploads are tracked globally so auto-lock never interrupts one. */
export const uploadState = { active: 0 };

function put(url: string, data: Uint8Array<ArrayBuffer>, onProgress: (loaded: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(data.byteLength);
        resolve();
      } else reject(new Error(`อัปโหลดไม่สำเร็จ (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('เชื่อมต่อไม่ได้ระหว่างอัปโหลด'));
    xhr.send(data);
  });
}

/**
 * Encrypts the three renditions on-device and uploads the ciphertext straight to storage.
 * Nothing readable ever leaves the phone.
 */
export async function uploadPhoto(
  albumId: string,
  file: File,
  proc: Processed,
  onProgress: (fraction: number) => void,
): Promise<Photo> {
  if (file.size > MAX_FILE_BYTES) throw new Error('ไฟล์ใหญ่เกิน 50MB');
  uploadState.active++;
  try {
    const id = crypto.randomUUID();
    const [tBytes, pBytes, oBytes] = await Promise.all([
      proc.thumb.arrayBuffer(),
      proc.preview.arrayBuffer(),
      file.arrayBuffer(),
    ]);
    const meta: Meta = {
      n: file.name || `photo-${Date.now()}.jpg`,
      t: file.type || sniffMime(new Uint8Array(oBytes, 0, Math.min(16, oBytes.byteLength))),
      s: file.size,
      m: file.lastModified || Date.now(),
    };
    const [t, p, o, info] = await Promise.all([
      encrypt(tBytes, blobAad(id, 't')),
      encrypt(pBytes, blobAad(id, 'p')),
      encrypt(oBytes, blobAad(id, 'o')),
      sealInfo(id, proc.placeholder, meta),
    ]);
    const total = t.byteLength + p.byteLength + o.byteLength;

    const res = await api<{ upload: Record<'t' | 'p' | 'o', string> }>(`/api/albums/${albumId}/photos`, {
      body: { id, w: proc.width, h: proc.height, bytes: total, info },
    });

    const loaded = { t: 0, p: 0, o: 0 };
    const report = () => onProgress((loaded.t + loaded.p + loaded.o) / total);
    const blobs = { t, p, o };
    await Promise.all(
      (['t', 'p', 'o'] as const).map((v) =>
        put(res.upload[v], blobs[v], (n) => {
          loaded[v] = n;
          report();
        }),
      ),
    );
    await api('/api/photos/commit', { body: { ids: [id] } });

    // Warm local caches → the new photo appears instantly, no re-download.
    primeInfo(id, proc.placeholder, meta);
    primePlain(id, 't', proc.thumb);
    void putCipher(id, 't', t);
    void putCipher(id, 'p', p);

    return { id, w: proc.width, h: proc.height, info, at: new Date().toISOString() };
  } finally {
    uploadState.active--;
  }
}
