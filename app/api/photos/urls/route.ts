import type { NextRequest } from 'next/server';
import { signVariant } from '@/lib/server/dto';
import { HttpError, json, readJson, route, uuidList } from '@/lib/server/http';
import { VARIANTS, type Variant } from '@/lib/server/store';

/** Short-lived download URLs for encrypted blobs: { ids, v: 't' | 'p' | 'o' } → { urls: { id: url } } */
export const POST = route(async (req: NextRequest) => {
  const { ids, v } = await readJson<{ ids?: unknown; v?: unknown }>(req);
  if (!VARIANTS.includes(v as Variant)) throw new HttpError(400, 'bad_variant');
  return json({ urls: await signVariant(uuidList(ids, 300), v as Variant) });
});
