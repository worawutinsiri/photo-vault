import type { NextRequest } from 'next/server';
import { HttpError, encText, isUuid, json, readJson, route } from '@/lib/server/http';
import { allBlobPaths, getStore } from '@/lib/server/store';

async function albumOr404(id: unknown) {
  if (!isUuid(id)) throw new HttpError(400, 'bad_id');
  const album = await getStore().getAlbum(id);
  if (!album) throw new HttpError(404, 'not_found');
  return album;
}

/** Rename (`name`) and/or set the cover (`cover`: photo id or null). */
export const PATCH = route(async (req: NextRequest, params) => {
  const album = await albumOr404(params.id);
  const body = await readJson<{ name?: unknown; cover?: unknown }>(req);
  const patch: { name_enc?: string; cover_photo_id?: string | null } = {};
  if (body.name !== undefined) patch.name_enc = encText(body.name, 2048);
  if (body.cover !== undefined) {
    if (body.cover === null) patch.cover_photo_id = null;
    else {
      if (!isUuid(body.cover)) throw new HttpError(400, 'bad_cover');
      const [photo] = await getStore().getPhotos([body.cover]);
      if (!photo || photo.album_id !== album.id || photo.status !== 'ready') throw new HttpError(400, 'bad_cover');
      patch.cover_photo_id = photo.id;
    }
  }
  await getStore().updateAlbum(album.id, patch);
  return json({ ok: true });
});

/** Deletes the album, its photo rows and every encrypted blob. */
export const DELETE = route(async (_req: NextRequest, params) => {
  const album = await albumOr404(params.id);
  const store = getStore();
  const ids = await store.albumPhotoIds(album.id);
  if (ids.length) await store.removeBlobs(allBlobPaths(ids));
  await store.deleteAlbum(album.id);
  return json({ ok: true, deleted: ids.length });
});
