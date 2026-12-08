import { Zip, ZipPassThrough } from 'fflate';
import { getInfo } from './info';
import { loadBlob } from './media';
import type { Photo } from './store';

function uniqueName(name: string, used: Set<string>): string {
  const clean = name.replace(/[\\/:*?"<>|]+/g, '_') || 'photo.jpg';
  if (!used.has(clean.toLowerCase())) {
    used.add(clean.toLowerCase());
    return clean;
  }
  const dot = clean.lastIndexOf('.');
  const base = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';
  for (let i = 2; ; i++) {
    const n = `${base} (${i})${ext}`;
    if (!used.has(n.toLowerCase())) {
      used.add(n.toLowerCase());
      return n;
    }
  }
}

/** Downloads + decrypts the originals (3 at a time) and returns them as real files. */
export async function decryptOriginals(
  photos: Photo[],
  onProgress: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<File[]> {
  const out: File[] = new Array(photos.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < photos.length) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      const i = next++;
      const p = photos[i];
      const info = await getInfo(p);
      const blob = await loadBlob(p.id, 'o', info.t);
      out[i] = new File([blob], info.n, { type: blob.type, lastModified: info.m });
      onProgress(++done, photos.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const used = new Set<string>();
  return out.map((f) => {
    const name = uniqueName(f.name, used);
    return name === f.name ? f : new File([f], name, { type: f.type, lastModified: f.lastModified });
  });
}

export function canShareFiles(files: File[]): boolean {
  try {
    return typeof navigator.share === 'function' && !!navigator.canShare?.({ files });
  } catch {
    return false;
  }
}

/** iOS share sheet → "Save N Images" puts them straight into Photos. Must run inside a tap. */
export async function shareFiles(files: File[]): Promise<boolean> {
  try {
    await navigator.share({ files });
    return true;
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return false;
    throw e;
  }
}

/** Stored (uncompressed) ZIP — photos are already compressed, so this is fast. */
export async function zipFiles(files: File[]): Promise<Blob> {
  const datas = await Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer())));
  return new Promise((resolve, reject) => {
    const parts: BlobPart[] = [];
    const zip = new Zip((err, chunk, final) => {
      if (err) return reject(err);
      parts.push(chunk as Uint8Array<ArrayBuffer>);
      if (final) resolve(new Blob(parts, { type: 'application/zip' }));
    });
    files.forEach((f, i) => {
      const entry = new ZipPassThrough(f.name);
      entry.mtime = f.lastModified || Date.now();
      zip.add(entry);
      entry.push(datas[i], true);
    });
    zip.end();
  });
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function exportZipName(albumName: string): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${(albumName || 'vault').replace(/[\\/:*?"<>|]+/g, '_')}-${stamp}.zip`;
}
