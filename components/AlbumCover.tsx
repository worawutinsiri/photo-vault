'use client';
import { memo, useEffect, useState, type CSSProperties } from 'react';
import { getInfo, peekInfo } from '@/lib/client/info';
import type { CoverMode } from '@/lib/client/prefs';
import type { Photo } from '@/lib/client/store';
import { IconEyeOff, IconImages } from './icons';
import { PhotoTile } from './PhotoTile';

// Folder tints, picked per album so folders stay tellable apart without showing a photo.
const HUES = [258, 222, 192, 158, 34, 332];

export function albumHue(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return HUES[Math.abs(h) % HUES.length];
}

/**
 * What an album card shows, per the "หน้าปกอัลบั้ม" setting:
 *  folder — a tinted folder; nothing from the photos is decrypted or downloaded
 *  blur   — only the cover's 6×6 colour placeholder, heavily blurred (the image itself is never loaded)
 *  photo  — the real cover thumbnail
 */
export const AlbumCover = memo(function AlbumCover({
  mode,
  albumId,
  cover,
  filled,
}: {
  mode: CoverMode;
  albumId: string;
  cover: Photo | null;
  filled: boolean;
}) {
  if (mode === 'folder') return <FolderArt hue={albumHue(albumId)} filled={filled} />;
  if (!cover)
    return (
      <div className="album-empty">
        <IconImages size={34} />
      </div>
    );
  if (mode === 'blur') return <BlurArt photo={cover} />;
  return <PhotoTile photo={cover} />;
});

export function FolderArt({ hue, filled }: { hue: number; filled: boolean }) {
  return (
    <div className="album-folder" style={{ '--h': hue } as CSSProperties}>
      <div className="folder">
        <div className="folder-back" />
        {filled && <div className="folder-paper" />}
        <div className="folder-front" />
      </div>
    </div>
  );
}

/** `photo` null → a demo gradient (used by the settings preview when there is no cover yet). */
export function BlurArt({ photo, small }: { photo: Photo | null; small?: boolean }) {
  const [ph, setPh] = useState(() => (photo ? peekInfo(photo.id)?.ph : undefined));

  useEffect(() => {
    if (!photo) return;
    const hit = peekInfo(photo.id);
    if (hit) {
      setPh(hit.ph);
      return;
    }
    let alive = true;
    getInfo(photo).then(
      (i) => alive && setPh(i.ph),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [photo]);

  return (
    <div className="album-blurred">
      <div
        className={`album-blur-img ${photo ? '' : 'demo'}`}
        style={ph ? { backgroundImage: `url(${ph})` } : undefined}
      />
      <span className="album-veil">
        <IconEyeOff size={small ? 14 : 20} />
      </span>
    </div>
  );
}
