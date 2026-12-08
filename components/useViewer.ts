'use client';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type PhotoSwipe from 'photoswipe';
import type { SlideData } from 'photoswipe';
import { previewSize } from '@/lib/client/image';
import { peekInfo } from '@/lib/client/info';
import { peek, subscribe } from '@/lib/client/media';
import type { Photo } from '@/lib/client/store';
import { svgClose, svgShare, svgTrash } from './icons';

const loadModule = (() => {
  let p: Promise<typeof import('photoswipe')> | null = null;
  return () => (p ??= import('photoswipe'));
})();

const cellFor = (id: string) => document.querySelector<HTMLElement>(`[data-pid="${id}"]`);

/**
 * Full-screen viewer (PhotoSwipe: swipe, pinch-zoom, swipe-down to close).
 * Opens instantly on the already-decrypted thumbnail, then swaps in the decrypted
 * 2048px preview. Neighbours preload; previews are released as slides are recycled.
 */
export function useViewer(handlers: { onShare: (p: Photo) => void; onDelete: (p: Photo) => void }) {
  const pswpRef = useRef<PhotoSwipe | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const t = setTimeout(() => void loadModule(), 600); // warm the chunk
    return () => {
      clearTimeout(t);
      pswpRef.current?.destroy();
      pswpRef.current = null;
    };
  }, []);

  const open = useCallback(async (photos: Photo[], index: number) => {
    if (pswpRef.current) return;
    const { default: PhotoSwipeCtor } = await loadModule();

    const dataSource: SlideData[] = photos.map((p) => {
      const s = previewSize(p.w, p.h);
      // No `src` (the preview is decrypted on demand in contentLoadImage), so the
      // type must be explicit: without it PhotoSwipe treats the slide as empty HTML.
      return { id: p.id, type: 'image', width: s.w, height: s.h, alt: '' };
    });

    const pswp = new PhotoSwipeCtor({
      dataSource,
      index,
      bgOpacity: 1,
      showHideAnimationType: 'zoom',
      loop: false,
      zoom: false,
      wheelToZoom: true,
      preload: [1, 2],
      maxZoomLevel: 3,
      secondaryZoomLevel: 2,
      paddingFn: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
      closeSVG: svgClose,
      closeTitle: 'ปิด',
      arrowPrevTitle: 'ก่อนหน้า',
      arrowNextTitle: 'ถัดไป',
      errorMsg: 'โหลดรูปไม่สำเร็จ',
      indexIndicatorSep: ' / ',
      mainClass: 'pv-viewer',
    });
    pswpRef.current = pswp;

    const releases = new Map<object, () => void>();

    // Thumbnail cell (for the zoom animation) + decrypted thumbnail as the instant placeholder.
    pswp.addFilter('itemData', (item, i) => {
      const id = photos[i]?.id;
      if (!id) return item;
      return {
        ...item,
        element: cellFor(id) ?? undefined,
        thumbCropped: true,
        msrc: peek(id, 't') ?? peekInfo(id)?.ph,
      };
    });
    pswp.addFilter('placeholderSrc', (src, content) => (content.data.msrc as string | undefined) || src);

    pswp.on('contentLoadImage', (e) => {
      const { content } = e;
      const id = content.data.id as string | undefined;
      if (!id || !content.element) return;
      e.preventDefault();
      const img = content.element as HTMLImageElement;
      content.state = 'loading';
      releases.get(content)?.();
      releases.set(
        content,
        subscribe(
          id,
          'p',
          (url) => {
            img.onload = () => content.onLoaded();
            img.onerror = () => content.onError();
            img.alt = '';
            img.src = url;
          },
          () => content.onError(),
        ),
      );
    });

    pswp.on('contentDestroy', ({ content }) => {
      releases.get(content)?.();
      releases.delete(content);
    });

    pswp.on('uiRegister', () => {
      pswp.ui?.registerElement({
        name: 'pv-share',
        order: 8,
        isButton: true,
        title: 'ส่งออก / บันทึก',
        html: svgShare,
        onClick: () => {
          const p = photos[pswp.currIndex];
          if (p) handlersRef.current.onShare(p);
        },
      });
      pswp.ui?.registerElement({
        name: 'pv-delete',
        order: 9,
        isButton: true,
        title: 'ลบ',
        html: svgTrash,
        onClick: () => {
          const p = photos[pswp.currIndex];
          if (p) handlersRef.current.onDelete(p);
        },
      });
    });

    // Make sure the closing zoom lands on a visible grid cell.
    pswp.on('close', () => {
      const p = photos[pswp.currIndex];
      const el = p && cellFor(p.id);
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.top < 80 || r.bottom > window.innerHeight - 90) el.scrollIntoView({ block: 'center' });
    });

    pswp.on('destroy', () => {
      releases.forEach((r) => r());
      releases.clear();
      if (pswpRef.current === pswp) pswpRef.current = null;
    });

    pswp.init();
  }, []);

  const close = useCallback(() => pswpRef.current?.close(), []);

  return useMemo(() => ({ open, close }), [open, close]);
}
