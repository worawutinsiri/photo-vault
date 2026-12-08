export interface Settings {
  pinHash: string | null;
  pinVersion: number;
  failedAttempts: number;
  lockedUntil: number | null; // epoch ms
}

export interface PhotoRow {
  id: string;
  album_id: string;
  width: number;
  height: number;
  bytes: number;
  info_enc: string;
  status: 'pending' | 'ready';
  created_at: string;
}

export interface AlbumRow {
  id: string;
  name_enc: string;
  cover_photo_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AlbumSummary {
  id: string;
  name_enc: string;
  created_at: string;
  updated_at: string;
  photo_count: number;
  cover: PhotoRow | null;
}

export interface Store {
  kind: 'supabase' | 'local';

  getSettings(): Promise<Settings>;
  saveSettings(patch: Partial<Settings>): Promise<void>;

  listAlbums(): Promise<AlbumSummary[]>;
  getAlbum(id: string): Promise<AlbumRow | null>;
  createAlbum(id: string, nameEnc: string): Promise<void>;
  updateAlbum(id: string, patch: { name_enc?: string; cover_photo_id?: string | null; touch?: boolean }): Promise<void>;
  deleteAlbum(id: string): Promise<void>;

  /** Ready photos of an album, newest first. */
  listPhotos(albumId: string): Promise<PhotoRow[]>;
  /** Every photo id in an album, any status (for deletion). */
  albumPhotoIds(albumId: string): Promise<string[]>;
  getPhotos(ids: string[]): Promise<PhotoRow[]>;
  insertPhoto(row: Omit<PhotoRow, 'status' | 'created_at'>): Promise<void>;
  /** Marks pending photos ready; returns the affected album ids. */
  markReady(ids: string[]): Promise<string[]>;
  deletePhotos(ids: string[]): Promise<void>;
  /** Pending uploads older than the given age (abandoned). */
  stalePending(olderThanMs: number, limit: number): Promise<string[]>;

  signUpload(path: string): Promise<string>;
  signDownloads(paths: string[], ttlSec: number): Promise<Record<string, string>>;
  removeBlobs(paths: string[]): Promise<void>;
}

export const VARIANTS = ['t', 'p', 'o'] as const;
export type Variant = (typeof VARIANTS)[number];

export const blobPath = (photoId: string, v: Variant) => `${photoId}/${v}.bin`;
export const allBlobPaths = (ids: string[]) => ids.flatMap((id) => VARIANTS.map((v) => blobPath(id, v)));

export const defaultSettings = (): Settings => ({
  pinHash: null,
  pinVersion: 1,
  failedAttempts: 0,
  lockedUntil: null,
});
