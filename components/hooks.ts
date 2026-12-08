'use client';
import { useEffect, useState, type RefObject } from 'react';

// One IntersectionObserver per margin, shared by every tile — cheap even for thousands.
const observers = new Map<string, { io: IntersectionObserver; cbs: Map<Element, (v: boolean) => void> }>();

export function useNear(ref: RefObject<Element | null>, margin = '900px 0px'): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let o = observers.get(margin);
    if (!o) {
      const cbs = new Map<Element, (v: boolean) => void>();
      const io = new IntersectionObserver(
        (entries) => entries.forEach((e) => cbs.get(e.target)?.(e.isIntersecting)),
        { rootMargin: margin },
      );
      o = { io, cbs };
      observers.set(margin, o);
    }
    o.cbs.set(el, setNear);
    o.io.observe(el);
    const obs = o;
    return () => {
      obs.io.unobserve(el);
      obs.cbs.delete(el);
    };
  }, [ref, margin]);
  return near;
}

/** True once the large page title has scrolled under the top bar (iOS-style compact header). */
export function useCompact(ref: RefObject<Element | null>): boolean {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setCompact(!e.isIntersecting), {
      rootMargin: '-56px 0px 0px 0px',
      threshold: 0,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return compact;
}

export function usePersistentState<T extends string | number>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    const raw = localStorage.getItem(key);
    if (raw !== null) setValue((typeof initial === 'number' ? Number(raw) : raw) as T);
  }, [key, initial]);
  const set = (v: T) => {
    setValue(v);
    localStorage.setItem(key, String(v));
  };
  return [value, set] as const;
}

/** Keeps the screen awake while `active` (long uploads on iPhone). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = () =>
      navigator.wakeLock
        .request('screen')
        .then((l) => {
          if (cancelled) void l.release();
          else lock = l;
        })
        .catch(() => {});
    void acquire();
    const onVis = () => document.visibilityState === 'visible' && void acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release().catch(() => {});
    };
  }, [active]);
}
