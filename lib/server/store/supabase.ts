import { createClient } from '@supabase/supabase-js';
import { defaultSettings, type AlbumSummary, type PhotoRow, type Settings, type Store } from './types';

const PHOTO_COLS = 'id, album_id, width, height, bytes, info_enc, status, created_at';

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function ok<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export function createSupabaseStore(): Store {
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const bucketName = process.env.SUPABASE_BUCKET || 'vault';
  const bucket = () => db.storage.from(bucketName);

  async function photosByIds(ids: string[]): Promise<PhotoRow[]> {
    const out: PhotoRow[] = [];
    for (const part of chunk(ids, 100)) {
      out.push(...(ok(await db.from('photos').select(PHOTO_COLS).in('id', part)) as PhotoRow[]));
    }
    return out;
  }

  return {
    kind: 'supabase',

    async getSettings(): Promise<Settings> {
      const row = ok(await db.from('app_settings').select('*').eq('id', 1).maybeSingle()) as Record<string, any> | null;
      if (!row) return defaultSettings();
      return {
        pinHash: row.pin_hash ?? null,
        pinVersion: row.pin_version ?? 1,
        failedAttempts: row.failed_attempts ?? 0,
        lockedUntil: row.locked_until ? Date.parse(row.locked_until) : null,
      };
    },

    async saveSettings(p) {
      const row: Record<string, unknown> = { id: 1 };
      if ('pinHash' in p) row.pin_hash = p.pinHash;
      if ('pinVersion' in p) row.pin_version = p.pinVersion;
      if ('failedAttempts' in p) row.failed_attempts = p.failedAttempts;
      if ('lockedUntil' in p) row.locked_until = p.lockedUntil ? new Date(p.lockedUntil).toISOString() : null;
      ok(await db.from('app_settings').upsert(row));
    },

    async listAlbums(): Promise<AlbumSummary[]> {
      const rows = ok(
        await db.from('album_summaries').select('*').order('created_at', { ascending: false }),
      ) as Array<Record<string, any>>;
      const coverIds = rows.map((r) => r.cover_id).filter(Boolean) as string[];
      const covers = new Map((await photosByIds(coverIds)).map((p) => [p.id, p]));
      return rows.map((r) => ({
        id: r.id,
        name_enc: r.name_enc,
        created_at: r.created_at,
        updated_at: r.updated_at,
        photo_count: r.photo_count ?? 0,
        cover: r.cover_id ? (covers.get(r.cover_id) ?? null) : null,
      }));
    },

    async getAlbum(id) {
      return ok(await db.from('albums').select('*').eq('id', id).maybeSingle());
    },

    async createAlbum(id, nameEnc) {
      ok(await db.from('albums').insert({ id, name_enc: nameEnc }));
    },

    async updateAlbum(id, patch) {
      const row: Record<string, unknown> = {};
      if (patch.name_enc !== undefined) row.name_enc = patch.name_enc;
      if (patch.cover_photo_id !== undefined) row.cover_photo_id = patch.cover_photo_id;
      if (patch.touch) row.updated_at = new Date().toISOString();
      if (Object.keys(row).length) ok(await db.from('albums').update(row).eq('id', id));
    },

    async deleteAlbum(id) {
      ok(await db.from('albums').delete().eq('id', id));
    },

    async listPhotos(albumId) {
      // PostgREST caps responses (1000 rows by default) — page through.
      const out: PhotoRow[] = [];
      const page = 1000;
      for (let from = 0; ; from += page) {
        const rows = ok(
          await db
            .from('photos')
            .select(PHOTO_COLS)
            .eq('album_id', albumId)
            .eq('status', 'ready')
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
            .range(from, from + page - 1),
        ) as PhotoRow[];
        out.push(...rows);
        if (rows.length < page) break;
      }
      return out;
    },

    async albumPhotoIds(albumId) {
      const out: string[] = [];
      const page = 1000;
      for (let from = 0; ; from += page) {
        const rows = ok(
          await db.from('photos').select('id').eq('album_id', albumId).order('id').range(from, from + page - 1),
        ) as Array<{ id: string }>;
        out.push(...rows.map((r) => r.id));
        if (rows.length < page) break;
      }
      return out;
    },

    getPhotos: photosByIds,

    async insertPhoto(row) {
      ok(await db.from('photos').insert({ ...row, status: 'pending' }));
    },

    async markReady(ids) {
      const albums = new Set<string>();
      for (const part of chunk(ids, 100)) {
        const rows = ok(
          await db.from('photos').update({ status: 'ready' }).in('id', part).eq('status', 'pending').select('album_id'),
        ) as Array<{ album_id: string }>;
        rows.forEach((r) => albums.add(r.album_id));
      }
      return [...albums];
    },

    async deletePhotos(ids) {
      for (const part of chunk(ids, 100)) ok(await db.from('photos').delete().in('id', part));
    },

    async stalePending(olderThanMs, limit) {
      const before = new Date(Date.now() - olderThanMs).toISOString();
      const rows = ok(
        await db.from('photos').select('id').eq('status', 'pending').lt('created_at', before).limit(limit),
      ) as Array<{ id: string }>;
      return rows.map((r) => r.id);
    },

    async signUpload(path) {
      const data = ok(await bucket().createSignedUploadUrl(path, { upsert: true }));
      if (!data?.signedUrl) throw new Error(`could not sign upload for ${path}`);
      return data.signedUrl;
    },

    async signDownloads(paths, ttlSec) {
      const out: Record<string, string> = {};
      for (const part of chunk(paths, 500)) {
        const data = ok(await bucket().createSignedUrls(part, ttlSec));
        for (const d of data ?? []) if (d.signedUrl && d.path) out[d.path] = d.signedUrl;
      }
      return out;
    },

    async removeBlobs(paths) {
      for (const part of chunk(paths, 500)) ok(await bucket().remove(part));
    },
  };
}
