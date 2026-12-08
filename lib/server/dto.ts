import { blobPath, getStore, type PhotoRow, type Variant } from './store';

export const URL_TTL: Record<Variant, number> = { t: 3600, p: 3600, o: 900 };

export interface PhotoDto {
  id: string;
  w: number;
  h: number;
  info: string;
  at: string;
  /** Pre-signed thumbnail URL (only for the first screenful, to skip a round trip). */
  t?: string;
}

export function photoDto(p: PhotoRow, thumbUrl?: string): PhotoDto {
  return { id: p.id, w: p.width, h: p.height, info: p.info_enc, at: p.created_at, t: thumbUrl };
}

/** Signs one variant for many photos; returns photoId → url. */
export async function signVariant(ids: string[], v: Variant): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const paths = ids.map((id) => blobPath(id, v));
  const signed = await getStore().signDownloads(paths, URL_TTL[v]);
  const out: Record<string, string> = {};
  ids.forEach((id, i) => {
    const url = signed[paths[i]];
    if (url) out[id] = url;
  });
  return out;
}
