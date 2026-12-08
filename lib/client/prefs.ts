'use client';
/**
 * Per-device display/lock preferences (localStorage). Not secret, and only
 * whitelisted values are ever accepted back from storage.
 */
import { Atom } from './store';

export type CoverMode = 'folder' | 'blur' | 'photo';
export const COVER_MODES: readonly CoverMode[] = ['folder', 'blur', 'photo'];
export const LOCK_MINUTES = [2, 10, 60, 180] as const;

export interface Prefs {
  cover: CoverMode;
  lockMin: number;
}

const KEY = 'pv_prefs';
const DEFAULTS: Prefs = { cover: 'folder', lockMin: 2 };

function sanitize(v: unknown): Prefs {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Prefs>;
  return {
    cover: COVER_MODES.includes(o.cover as CoverMode) ? (o.cover as CoverMode) : DEFAULTS.cover,
    lockMin: (LOCK_MINUTES as readonly number[]).includes(o.lockMin as number) ? (o.lockMin as number) : DEFAULTS.lockMin,
  };
}

function read(): Prefs {
  if (typeof window === 'undefined') return DEFAULTS;
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return DEFAULTS;
  }
}

export const prefsAtom = new Atom<Prefs>(read());

export function setPrefs(patch: Partial<Prefs>) {
  const next = sanitize({ ...prefsAtom.get(), ...patch });
  prefsAtom.set(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode / quota: keep it for this session only */
  }
}

export const lockAfterMs = () => prefsAtom.get().lockMin * 60_000;
export const lockLabel = (min: number) => (min < 60 ? `${min} นาที` : `${min / 60} ชม.`);

// Keep other open tabs in step.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) prefsAtom.set(read());
  });
}
