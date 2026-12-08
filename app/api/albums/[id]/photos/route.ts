import type { NextRequest } from 'next/server';
import { photoDto, signVariant } from '@/lib/server/dto';
import { HttpError, encText, isUuid, json, readJson, route } from '@/lib/server/http';
import { blobPath, getStore, VARIANTS } from '@/lib/server/store';

const MAX_BLOB_TOTAL = 3 * 52 * 1024 * 1024;

/** Album + its photos. Thumbnails for the first `sign` photos come pre-signed. */
export const GET = route(async (req: NextRequest, params) => {
  if (!isUuid(params.id)) throw new HttpError(400, 'bad_id');
  const store = getStore();
  const [album, photos] = await Promise.all([store.getAlbum(params.id), store.listPhotos(params.id)]);
  if (!album) throw new HttpError(404, 'not_found');
  const signCount = Math.min(Number(req.nextUrl.searchParams.get('sign') ?? 0) || 0, 120);
  const thumbs = await signVariant(photos.slice(0, signCount).map((p) => p.id), 't');
  return json({
    album: { id: album.id, name: album.name_enc, cover: album.cover_photo_id, at: album.created_at },
    photos: photos.map((p) => photoDto(p, thumbs[p.id])),
  });
});

/**
 * Start an upload: registers a pending photo row and returns signed upload URLs for its
 * three encrypted blobs (t = thumbnail, p = preview, o = original). The browser PUTs the
 * ciphertext straight to storage, then calls /api/photos/commit.
 */
export const POST = route(async (req: NextRequest, params) => {
  if (!isUuid(params.id)) throw new HttpError(400, 'bad_id');
  const body = await readJson<Record<string, unknown>>(req);
  const { id, w, h, bytes } = body;
  if (!isUuid(id)) throw new HttpError(400, 'bad_id');
  const intOk = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= max;
  if (!intOk(w, 100_000) || !intOk(h, 100_000)) throw new HttpError(400, 'bad_size');
  if (!intOk(bytes, MAX_BLOB_TOTAL)) throw new HttpError(413, 'too_large');
  const info = encText(body.info, 8192);

  const store = getStore();
  if (!(await store.getAlbum(params.id))) throw new HttpError(404, 'not_found');
  await store.insertPhoto({ id, album_id: params.id, width: w, height: h, bytes, info_enc: info });

  const urls = await Promise.all(VARIANTS.map((v) => store.signUpload(blobPath(id, v))));
  return json({ id, upload: Object.fromEntries(VARIANTS.map((v, i) => [v, urls[i]])) }, 201);
});
