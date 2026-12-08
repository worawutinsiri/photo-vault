import type { NextRequest } from 'next/server';
import { json, readJson, route, uuidList } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

/** Marks uploaded photos as ready (visible in the album). */
export const POST = route(async (req: NextRequest) => {
  const { ids } = await readJson<{ ids?: unknown }>(req);
  const list = uuidList(ids, 200);
  const store = getStore();
  const albums = await store.markReady(list);
  await Promise.all(albums.map((id) => store.updateAlbum(id, { touch: true })));
  return json({ ok: true });
});
