'use client';
import { useSyncExternalStore } from 'react';
import { api } from './api';
import { albumAad, decryptText, encryptText } from './crypto';
import { clearInfo } from './info';
import { clearMedia, forget, primeUrl } from './media';

export interface Photo {
  id: string;
  w: number;
  h: number;
  info: string;
  at: string;
}

export interface Album {
  id: string;
  name: string;
  count: number;
  at: string;
  cover: Photo | null;
}

export interface AlbumDetail {
  id: string;
  name: string;
  coverId: string | null;
  photos: Photo[];
}

// ---------------------------------------------------------------- tiny store

export class Atom<T> {
  private listeners = new Set<() => void>();
  constructor(private value: T) {}
  get = () => this.value;
  set(v: T) {
    this.value = v;
    this.listeners.forEach((l) => l());
  }
  update(fn: (v: T) => T) {
    this.set(fn(this.value));
  }
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
}

export function useAtom<T>(a: Atom<T>): T {
  return useSyncExternalStore(a.subscribe, a.get, a.get);
}

export const albumsAtom = new Atom<Album[] | null>(null);
const details = new Map<string, Atom<AlbumDetail | null>>();

export function detailAtom(albumId: string): Atom<AlbumDetail | null> {
  let a = details.get(albumId);
  if (!a) {
    a = new Atom<AlbumDetail | null>(null);
    details.set(albumId, a);
  }
  return a;
}

// ---------------------------------------------------------------- loading

interface PhotoDto extends Photo {
  t?: string;
}

function strip(p: PhotoDto): Photo {
  if (p.t) primeUrl(p.id, 't', p.t);
  return { id: p.id, w: p.w, h: p.h, info: p.info, at: p.at };
}

async function albumName(id: string, enc: string): Promise<string> {
  try {
    return await decryptText(enc, albumAad(id));
  } catch {
    return '(ถอดรหัสไม่ได้)';
  }
}

let albumsLoading: Promise<void> | null = null;
export function loadAlbums(): Promise<void> {
  return (albumsLoading ??= (async () => {
    try {
      const { albums } = await api<{
        albums: Array<{ id: string; name: string; count: number; at: string; cover: PhotoDto | null }>;
      }>('/api/albums');
      const list = await Promise.all(
        albums.map(async (a) => ({
          id: a.id,
          name: await albumName(a.id, a.name),
          count: a.count,
          at: a.at,
          cover: a.cover ? strip(a.cover) : null,
        })),
      );
      albumsAtom.set(list);
    } finally {
      albumsLoading = null;
    }
  })());
}

const detailLoading = new Map<string, Promise<void>>();
export function loadAlbum(albumId: string): Promise<void> {
  let p = detailLoading.get(albumId);
  if (!p) {
    p = (async () => {
      const data = await api<{
        album: { id: string; name: string; cover: string | null };
        photos: PhotoDto[];
      }>(`/api/albums/${albumId}/photos?sign=60`);
      detailAtom(albumId).set({
        id: data.album.id,
        name: await albumName(data.album.id, data.album.name),
        coverId: data.album.cover,
        photos: data.photos.map(strip),
      });
    })().finally(() => detailLoading.delete(albumId));
    detailLoading.set(albumId, p);
  }
  return p;
}

// ---------------------------------------------------------------- mutations

function patchAlbum(id: string, fn: (a: Album) => Album) {
  albumsAtom.update((list) => list?.map((a) => (a.id === id ? fn(a) : a)) ?? list);
}

function patchDetail(id: string, fn: (d: AlbumDetail) => AlbumDetail) {
  detailAtom(id).update((d) => (d ? fn(d) : d));
}

export async function createAlbum(name: string): Promise<string> {
  const id = crypto.randomUUID();
  await api('/api/albums', { body: { id, name: await encryptText(name, albumAad(id)) } });
  const album: Album = { id, name, count: 0, at: new Date().toISOString(), cover: null };
  albumsAtom.update((list) => [album, ...(list ?? [])]);
  detailAtom(id).set({ id, name, coverId: null, photos: [] });
  return id;
}

export async function renameAlbum(id: string, name: string) {
  await api(`/api/albums/${id}`, { method: 'PATCH', body: { name: await encryptText(name, albumAad(id)) } });
  patchAlbum(id, (a) => ({ ...a, name }));
  patchDetail(id, (d) => ({ ...d, name }));
}

export async function deleteAlbum(id: string) {
  const ids = detailAtom(id).get()?.photos.map((p) => p.id) ?? [];
  await api(`/api/albums/${id}`, { method: 'DELETE' });
  albumsAtom.update((list) => list?.filter((a) => a.id !== id) ?? list);
  details.delete(id);
  forget(ids);
}

export async function setCover(albumId: string, photo: Photo) {
  await api(`/api/albums/${albumId}`, { method: 'PATCH', body: { cover: photo.id } });
  patchAlbum(albumId, (a) => ({ ...a, cover: photo }));
  patchDetail(albumId, (d) => ({ ...d, coverId: photo.id }));
}

function coverFor(d: AlbumDetail): Photo | null {
  return d.photos.find((p) => p.id === d.coverId) ?? d.photos[0] ?? null;
}

export async function deletePhotos(albumId: string, ids: string[]) {
  for (let i = 0; i < ids.length; i += 500) {
    await api('/api/photos/delete', { body: { ids: ids.slice(i, i + 500) } });
  }
  const gone = new Set(ids);
  patchDetail(albumId, (d) => ({
    ...d,
    coverId: d.coverId && gone.has(d.coverId) ? null : d.coverId,
    photos: d.photos.filter((p) => !gone.has(p.id)),
  }));
  const next = detailAtom(albumId).get();
  patchAlbum(albumId, (a) =>
    next ? { ...a, count: next.photos.length, cover: coverFor(next) } : { ...a, count: Math.max(0, a.count - ids.length) },
  );
  forget(ids);
}

/** Show a freshly uploaded photo immediately (newest first). */
export function addPhoto(albumId: string, photo: Photo) {
  patchDetail(albumId, (d) => ({ ...d, photos: [photo, ...d.photos] }));
  const next = detailAtom(albumId).get();
  patchAlbum(albumId, (a) => ({
    ...a,
    count: next ? next.photos.length : a.count + 1,
    cover: next ? coverFor(next) : (a.cover ?? photo),
  }));
}

/** Wipe all decrypted state (on lock). */
export function resetAll() {
  albumsAtom.set(null);
  details.clear();
  clearInfo();
  clearMedia();
}
