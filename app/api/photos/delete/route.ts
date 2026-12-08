import type { NextRequest } from 'next/server';
import { json, readJson, route, uuidList } from '@/lib/server/http';
import { allBlobPaths, getStore } from '@/lib/server/store';

export const POST = route(async (req: NextRequest) => {
  const { ids } = await readJson<{ ids?: unknown }>(req);
  const list = uuidList(ids, 500);
  const store = getStore();
  const found = (await store.getPhotos(list)).map((p) => p.id);
  if (found.length) {
    await store.removeBlobs(allBlobPaths(found));
    await store.deletePhotos(found);
  }
  return json({ ok: true, deleted: found.length });
});
