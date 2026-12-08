import { after, type NextRequest } from 'next/server';
import { photoDto, signVariant } from '@/lib/server/dto';
import { HttpError, encText, isUuid, json, readJson, route } from '@/lib/server/http';
import { allBlobPaths, getStore } from '@/lib/server/store';

const STALE_PENDING_MS = 6 * 3600 * 1000;

export const GET = route(async () => {
  const store = getStore();
  const albums = await store.listAlbums();
  const coverIds = albums.map((a) => a.cover?.id).filter(Boolean) as string[];
  const thumbs = await signVariant(coverIds, 't');

  // Abandoned uploads (tab closed mid-upload) — tidy up after responding.
  after(async () => {
    try {
      const stale = await store.stalePending(STALE_PENDING_MS, 100);
      if (stale.length) {
        await store.removeBlobs(allBlobPaths(stale));
        await store.deletePhotos(stale);
      }
    } catch (e) {
      console.warn('[cleanup]', e);
    }
  });

  return json({
    albums: albums.map((a) => ({
      id: a.id,
      name: a.name_enc,
      count: a.photo_count,
      at: a.created_at,
      cover: a.cover ? photoDto(a.cover, thumbs[a.cover.id]) : null,
    })),
  });
});

export const POST = route(async (req: NextRequest) => {
  const body = await readJson<{ id?: unknown; name?: unknown }>(req);
  if (!isUuid(body.id)) throw new HttpError(400, 'bad_id');
  const name = encText(body.name, 2048);
  await getStore().createAlbum(body.id, name);
  return json({ ok: true }, 201);
});
