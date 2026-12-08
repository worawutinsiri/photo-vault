/**
 * Local development driver — keeps rows in .data/db.json and encrypted blobs in .data/blobs.
 * Mirrors the Supabase driver (including signed URLs) so the whole app can run offline.
 * Never used on Vercel.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, signingKey } from '../config';
import { defaultSettings, type AlbumRow, type AlbumSummary, type PhotoRow, type Settings, type Store } from './types';

interface Db {
  settings: Settings;
  albums: AlbumRow[];
  photos: PhotoRow[];
}

const DB_FILE = path.join(DATA_DIR, 'db.json');
export const BLOB_DIR = path.join(DATA_DIR, 'blobs');

let cache: Db | null = null;

function load(): Db {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as Db;
  } catch {
    cache = { settings: defaultSettings(), albums: [], photos: [] };
  }
  return cache;
}

function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cache));
  fs.renameSync(tmp, DB_FILE);
}

const byNewest = (a: { created_at: string }, b: { created_at: string }) => b.created_at.localeCompare(a.created_at);

export function signLocal(method: string, blobPath: string, exp: number): string {
  return crypto.createHmac('sha256', signingKey()).update(`${method}:${blobPath}:${exp}`).digest('base64url');
}

export function verifyLocal(method: string, blobPath: string, exp: number, sig: string): boolean {
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const want = Buffer.from(signLocal(method, blobPath, exp));
  const got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

export function localBlobFile(blobPath: string): string {
  const file = path.resolve(BLOB_DIR, blobPath);
  if (!file.startsWith(path.resolve(BLOB_DIR) + path.sep)) throw new Error('bad path');
  return file;
}

function signedUrl(method: 'GET' | 'PUT', blobPath: string, ttlSec: number) {
  const exp = Date.now() + ttlSec * 1000;
  return `/api/dev-blob/${blobPath}?e=${exp}&s=${signLocal(method, blobPath, exp)}`;
}

export function createLocalStore(): Store {
  return {
    kind: 'local',

    async getSettings() {
      return { ...load().settings };
    },

    async saveSettings(patch) {
      const db = load();
      db.settings = { ...db.settings, ...patch };
      save();
    },

    async listAlbums(): Promise<AlbumSummary[]> {
      const db = load();
      return [...db.albums].sort(byNewest).map((a) => {
        const ready = db.photos.filter((p) => p.album_id === a.id && p.status === 'ready').sort(byNewest);
        const cover = (a.cover_photo_id && ready.find((p) => p.id === a.cover_photo_id)) || ready[0] || null;
        return {
          id: a.id,
          name_enc: a.name_enc,
          created_at: a.created_at,
          updated_at: a.updated_at,
          photo_count: ready.length,
          cover,
        };
      });
    },

    async getAlbum(id) {
      return load().albums.find((a) => a.id === id) ?? null;
    },

    async createAlbum(id, nameEnc) {
      const db = load();
      if (db.albums.some((a) => a.id === id)) throw new Error('duplicate album id');
      const now = new Date().toISOString();
      db.albums.push({ id, name_enc: nameEnc, cover_photo_id: null, created_at: now, updated_at: now });
      save();
    },

    async updateAlbum(id, patch) {
      const a = load().albums.find((x) => x.id === id);
      if (!a) return;
      if (patch.name_enc !== undefined) a.name_enc = patch.name_enc;
      if (patch.cover_photo_id !== undefined) a.cover_photo_id = patch.cover_photo_id;
      if (patch.touch) a.updated_at = new Date().toISOString();
      save();
    },

    async deleteAlbum(id) {
      const db = load();
      db.albums = db.albums.filter((a) => a.id !== id);
      db.photos = db.photos.filter((p) => p.album_id !== id);
      save();
    },

    async listPhotos(albumId) {
      return load()
        .photos.filter((p) => p.album_id === albumId && p.status === 'ready')
        .sort(byNewest);
    },

    async albumPhotoIds(albumId) {
      return load()
        .photos.filter((p) => p.album_id === albumId)
        .map((p) => p.id);
    },

    async getPhotos(ids) {
      const set = new Set(ids);
      return load().photos.filter((p) => set.has(p.id));
    },

    async insertPhoto(row) {
      const db = load();
      if (db.photos.some((p) => p.id === row.id)) throw new Error('duplicate photo id');
      db.photos.push({ ...row, status: 'pending', created_at: new Date().toISOString() });
      save();
    },

    async markReady(ids) {
      const set = new Set(ids);
      const albums = new Set<string>();
      for (const p of load().photos) {
        if (set.has(p.id) && p.status === 'pending') {
          p.status = 'ready';
          albums.add(p.album_id);
        }
      }
      save();
      return [...albums];
    },

    async deletePhotos(ids) {
      const db = load();
      const set = new Set(ids);
      db.photos = db.photos.filter((p) => !set.has(p.id));
      for (const a of db.albums) if (a.cover_photo_id && set.has(a.cover_photo_id)) a.cover_photo_id = null;
      save();
    },

    async stalePending(olderThanMs, limit) {
      const before = Date.now() - olderThanMs;
      return load()
        .photos.filter((p) => p.status === 'pending' && Date.parse(p.created_at) < before)
        .slice(0, limit)
        .map((p) => p.id);
    },

    async signUpload(blobPath) {
      return signedUrl('PUT', blobPath, 2 * 3600);
    },

    async signDownloads(paths, ttlSec) {
      const out: Record<string, string> = {};
      for (const p of paths) if (fs.existsSync(localBlobFile(p))) out[p] = signedUrl('GET', p, ttlSec);
      return out;
    },

    async removeBlobs(paths) {
      for (const p of paths) fs.rmSync(localBlobFile(p), { force: true });
    },
  };
}
