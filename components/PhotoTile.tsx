'use client';
import { memo, useEffect, useRef, useState } from 'react';
import { getInfo, peekInfo } from '@/lib/client/info';
import { peek, subscribe } from '@/lib/client/media';
import type { Photo } from '@/lib/client/store';
import { useNear } from './hooks';

/**
 * A square, cover-cropped thumbnail:
 *  1. blurred 6×6 placeholder (decrypted from the DB row) — instant
 *  2. decrypted thumbnail fades in on top
 * Far-off tiles drop their <img> so long albums stay light on memory.
 */
export const PhotoTile = memo(function PhotoTile({ photo }: { photo: Photo }) {
  const ref = useRef<HTMLDivElement>(null);
  const near = useNear(ref);
  const [ph, setPh] = useState(() => peekInfo(photo.id)?.ph);
  const [url, setUrl] = useState<string | undefined>();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!near) {
      setUrl(undefined);
      setLoaded(false);
      return;
    }
    let alive = true;
    if (!peekInfo(photo.id)) {
      getInfo(photo).then(
        (i) => alive && setPh(i.ph),
        () => {},
      );
    }
    const cached = peek(photo.id, 't');
    if (cached) setUrl(cached);
    setFailed(false);
    const release = subscribe(
      photo.id,
      't',
      (u) => alive && setUrl(u),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
      release();
    };
  }, [near, photo]);

  return (
    <div ref={ref} className={`tile ${failed ? 'failed' : ''}`} style={ph ? { backgroundImage: `url(${ph})` } : undefined}>
      {url && (
        <img
          src={url}
          alt=""
          decoding="async"
          draggable={false}
          className={loaded ? 'in' : ''}
          onLoad={() => setLoaded(true)}
        />
      )}
    </div>
  );
});
