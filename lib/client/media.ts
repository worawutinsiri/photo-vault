/**
 * Loads encrypted blobs and hands out decrypted object URLs — tuned for fast scrolling:
 *  - signed URLs are requested in batches (one round trip for a whole screenful)
 *  - ciphertext is kept in the Cache API (still encrypted at rest) → second visit = no network
 *  - jobs run LIFO with a concurrency cap, so whatever was scrolled to last loads first;
 *    jobs whose cell scrolled away before starting are dropped
 *  - decrypted object URLs are ref-counted and LRU-evicted only when nothing shows them
 */
import { api } from './api';
import { blobAad, decrypt } from './crypto';
import { sniffMime } from './image';

export type Variant = 't' | 'p' | 'o';
type Cached = 't' | 'p';

const CACHE_NAME = 'pv-blobs-v1';
const URL_FRESH_MS = 40 * 60_000;
const LIMIT: Record<Cached, number> = { t: 8, p: 3 };
const KEEP: Record<Cached, number> = { t: 400, p: 8 };

let generation = 0;

// ---------------------------------------------------------------- signed URLs

const signed = new Map<string, { url: string; at: number }>();
type Waiter = { resolve: (url: string) => void; reject: (e: unknown) => void };
const waiting: Record<Variant, Map<string, Waiter[]>> = { t: new Map(), p: new Map(), o: new Map() };
const timers: Record<Variant, ReturnType<typeof setTimeout> | null> = { t: null, p: null, o: null };

export function primeUrl(id: string, v: Variant, url: string) {
  signed.set(`${id}:${v}`, { url, at: Date.now() });
}

function signedUrl(id: string, v: Variant): Promise<string> {
  const hit = signed.get(`${id}:${v}`);
  if (hit && Date.now() - hit.at < URL_FRESH_MS) return Promise.resolve(hit.url);
  return new Promise((resolve, reject) => {
    const list = waiting[v].get(id) ?? [];
    list.push({ resolve, reject });
    waiting[v].set(id, list);
    timers[v] ??= setTimeout(() => flush(v), 10);
  });
}

async function flush(v: Variant) {
  timers[v] = null;
  const entries = [...waiting[v].entries()];
  waiting[v].clear();
  for (let i = 0; i < entries.length; i += 300) {
    const part = entries.slice(i, i + 300);
    try {
      const { urls } = await api<{ urls: Record<string, string> }>('/api/photos/urls', {
        body: { ids: part.map(([id]) => id), v },
      });
      for (const [id, ws] of part) {
        const url = urls[id];
        if (url) primeUrl(id, v, url);
        ws.forEach((w) => (url ? w.resolve(url) : w.reject(new Error('missing'))));
      }
    } catch (e) {
      part.forEach(([, ws]) => ws.forEach((w) => w.reject(e)));
    }
  }
}

// ---------------------------------------------------------------- ciphertext

let cachePromise: Promise<Cache | null> | null = null;
function openCache(): Promise<Cache | null> {
  return (cachePromise ??=
    typeof caches === 'undefined' ? Promise.resolve(null) : caches.open(CACHE_NAME).catch(() => null));
}
const cacheKey = (id: string, v: Variant) => `/__pv/${id}/${v}`;

export async function putCipher(id: string, v: Cached, data: Uint8Array<ArrayBuffer>) {
  try {
    const c = await openCache();
    await c?.put(cacheKey(id, v), new Response(data));
  } catch {
    /* quota — ignore */
  }
}

async function fetchCipher(id: string, v: Variant): Promise<ArrayBuffer> {
  const cacheable = v !== 'o';
  if (cacheable) {
    const c = await openCache();
    const hit = await c?.match(cacheKey(id, v)).catch(() => undefined);
    if (hit) return hit.arrayBuffer();
  }
  for (let attempt = 0; ; attempt++) {
    const url = await signedUrl(id, v);
    const res = await fetch(url).catch(() => null);
    if (res?.ok) {
      const buf = await res.arrayBuffer();
      if (cacheable) void putCipher(id, v, new Uint8Array(buf.slice(0)));
      return buf;
    }
    signed.delete(`${id}:${v}`); // probably expired — re-sign once
    if (attempt >= 1) throw new Error(`download failed (${res?.status ?? 'network'})`);
  }
}

/** Fetch + decrypt one rendition. */
export async function loadBlob(id: string, v: Variant, type?: string): Promise<Blob> {
  const plain = new Uint8Array(await decrypt(await fetchCipher(id, v), blobAad(id, v)));
  return new Blob([plain], { type: type || sniffMime(plain) });
}

// ---------------------------------------------------------------- object URLs

interface Sub {
  ok: (url: string) => void;
  err?: (e: unknown) => void;
}
interface Entry {
  key: string;
  id: string;
  v: Cached;
  url?: string;
  refs: number;
  state: 'idle' | 'queued' | 'loading' | 'ready' | 'error';
  subs: Set<Sub>;
  last: number;
}

const entries = new Map<string, Entry>();
const queues: Record<Cached, Entry[]> = { t: [], p: [] };
const running: Record<Cached, number> = { t: 0, p: 0 };
const readyCount: Record<Cached, number> = { t: 0, p: 0 };

function entry(id: string, v: Cached): Entry {
  const key = `${id}:${v}`;
  let e = entries.get(key);
  if (!e) {
    e = { key, id, v, refs: 0, state: 'idle', subs: new Set(), last: Date.now() };
    entries.set(key, e);
  }
  return e;
}

export function peek(id: string, v: Cached): string | undefined {
  const e = entries.get(`${id}:${v}`);
  if (e?.url) e.last = Date.now();
  return e?.url;
}

/** Calls `ok(url)` once the decrypted rendition is ready. Returns the release function. */
export function subscribe(id: string, v: Cached, ok: Sub['ok'], err?: Sub['err']): () => void {
  const e = entry(id, v);
  e.refs++;
  e.last = Date.now();
  const sub: Sub = { ok, err };
  if (e.url) ok(e.url);
  else {
    e.subs.add(sub);
    if (e.state === 'idle' || e.state === 'error') {
      e.state = 'queued';
      queues[v].push(e);
      pump(v);
    }
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    e.refs--;
    e.subs.delete(sub);
    e.last = Date.now();
    if (e.refs === 0 && e.state === 'queued') e.state = 'idle'; // skipped when dequeued
    if (readyCount[v] > KEEP[v] + 24) evict(v);
  };
}

function pump(v: Cached) {
  const q = queues[v];
  while (running[v] < LIMIT[v] && q.length) {
    const e = q.pop()!; // LIFO
    if (e.state !== 'queued') continue;
    e.state = 'loading';
    running[v]++;
    const gen = generation;
    loadBlob(e.id, v)
      .then(
        (blob) => {
          if (gen !== generation) return;
          e.url = URL.createObjectURL(blob);
          e.state = 'ready';
          readyCount[v]++;
          e.subs.forEach((s) => s.ok(e.url!));
          e.subs.clear();
        },
        (err) => {
          if (gen !== generation) return;
          e.state = 'error';
          e.subs.forEach((s) => s.err?.(err));
          e.subs.clear();
        },
      )
      .finally(() => {
        if (gen !== generation) return;
        running[v]--;
        pump(v);
      });
  }
}

function evict(v: Cached) {
  const idle = [...entries.values()].filter((e) => e.v === v && e.url && e.refs === 0);
  const over = readyCount[v] - KEEP[v];
  if (over <= 0) return;
  idle.sort((a, b) => a.last - b.last);
  for (const e of idle.slice(0, over)) {
    URL.revokeObjectURL(e.url!);
    entries.delete(e.key);
    readyCount[v]--;
  }
}

/** Register an already-decrypted rendition (e.g. just uploaded) so it shows without a download. */
export function primePlain(id: string, v: Cached, blob: Blob) {
  const e = entry(id, v);
  if (e.url) return;
  e.url = URL.createObjectURL(blob);
  e.state = 'ready';
  readyCount[v]++;
  e.subs.forEach((s) => s.ok(e.url!));
  e.subs.clear();
}

/** Drops cached keys/URLs for deleted photos. */
export function forget(ids: string[]) {
  for (const id of ids) {
    for (const v of ['t', 'p'] as const) {
      const e = entries.get(`${id}:${v}`);
      if (e?.url) {
        URL.revokeObjectURL(e.url);
        readyCount[v]--;
      }
      entries.delete(`${id}:${v}`);
      void openCache().then((c) => c?.delete(cacheKey(id, v)));
    }
  }
}

/** Lock: revoke every decrypted URL and forget signed URLs (encrypted cache stays). */
export function clearMedia() {
  generation++;
  for (const e of entries.values()) if (e.url) URL.revokeObjectURL(e.url);
  entries.clear();
  signed.clear();
  for (const v of ['t', 'p'] as const) {
    queues[v] = [];
    running[v] = 0;
    readyCount[v] = 0;
  }
}
