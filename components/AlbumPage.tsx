'use client';
import { useParams, useRouter } from 'next/navigation';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, errorText } from '@/lib/client/api';
import {
  deleteAlbum,
  deletePhotos,
  detailAtom,
  loadAlbum,
  renameAlbum,
  setCover,
  useAtom,
  type Photo,
} from '@/lib/client/store';
import { ExportSheet } from './ExportSheet';
import { usePersistentState, useCompact } from './hooks';
import {
  IconCheck,
  IconChevronLeft,
  IconGrid,
  IconImagePlus,
  IconMore,
  IconPencil,
  IconShare,
  IconStar,
  IconTrash,
} from './icons';
import { consumeFromList } from './nav';
import { PhotoTile } from './PhotoTile';
import { ActionSheet, Confirm, Prompt, primeKeyboard, toast } from './ui';
import { Uploader, type UploaderHandle } from './Uploader';
import { useViewer } from './useViewer';

const COLS = [3, 4, 5] as const;

export default function AlbumPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const detail = useAtom(detailAtom(id));
  const fromList = useRef(false);
  const titleRef = useRef<HTMLDivElement>(null);
  const compact = useCompact(titleRef);
  const uploader = useRef<UploaderHandle>(null);

  const [cols, setCols] = usePersistentState<number>('pv_cols', 3);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [exporting, setExporting] = useState<Photo[] | null>(null);
  const [toDelete, setToDelete] = useState<Photo[] | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deletingAlbum, setDeletingAlbum] = useState(false);
  const [missing, setMissing] = useState(false);

  const consumed = useRef(false);
  useEffect(() => {
    if (consumed.current) return; // StrictMode runs effects twice in dev
    consumed.current = true;
    fromList.current = consumeFromList();
  }, []);

  useEffect(() => {
    loadAlbum(id).catch((e) => {
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) setMissing(true);
      else toast(errorText(e), 'error');
    });
  }, [id]);

  const photos = detail?.photos;

  const viewer = useViewer({
    onShare: (p) => setExporting([p]),
    onDelete: (p) => setToDelete([p]),
  });

  const goBack = () => {
    if (fromList.current) router.back();
    else router.replace('/');
  };

  const exitSelect = useCallback(() => {
    setSelecting(false);
    setSelected(new Set());
  }, []);

  const toggle = useCallback((pid: string) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(pid)) n.delete(pid);
      else n.add(pid);
      return n;
    });
  }, []);

  const onTap = useCallback(
    (pid: string) => {
      if (selecting) toggle(pid);
      else if (photos) viewer.open(photos, Math.max(0, photos.findIndex((p) => p.id === pid)));
    },
    [selecting, toggle, photos, viewer],
  );

  const onLongPress = useCallback(
    (pid: string) => {
      if (selecting) return;
      setSelecting(true);
      setSelected(new Set([pid]));
    },
    [selecting],
  );

  const selectedPhotos = () => (photos ?? []).filter((p) => selected.has(p.id));
  const allSelected = !!photos?.length && selected.size === photos.length;

  if (missing) {
    return (
      <div className="page">
        <header className="topbar">
          <button className="back-btn" onClick={() => router.replace('/')}>
            <IconChevronLeft size={26} /> อัลบั้ม
          </button>
        </header>
        <div className="empty">
          <h2>ไม่พบอัลบั้มนี้</h2>
          <p>อาจถูกลบไปแล้ว</p>
        </div>
      </div>
    );
  }

  const name = detail?.name ?? '';

  return (
    <div className={`page ${selecting ? 'selecting' : ''}`}>
      <header className={`topbar ${compact || selecting ? 'compact' : ''}`}>
        {selecting ? (
          <button
            className="text-btn"
            onClick={() => setSelected(allSelected ? new Set() : new Set(photos?.map((p) => p.id)))}
          >
            {allSelected ? 'ไม่เลือกเลย' : 'เลือกทั้งหมด'}
          </button>
        ) : (
          <button className="back-btn" onClick={goBack}>
            <IconChevronLeft size={26} /> อัลบั้ม
          </button>
        )}
        <div className="topbar-title">{selecting ? (selected.size ? `เลือก ${selected.size} รูป` : 'เลือกรูป') : name}</div>
        <div className="topbar-actions">
          {selecting ? (
            <button className="text-btn strong" onClick={exitSelect}>
              เสร็จ
            </button>
          ) : (
            <>
              {!!photos?.length && (
                <button className="pill-btn" onClick={() => setSelecting(true)}>
                  เลือก
                </button>
              )}
              <button className="icon-btn" onClick={() => setMenu(true)} aria-label="ตัวเลือก">
                <IconMore size={22} />
              </button>
            </>
          )}
        </div>
      </header>

      <div className="large-title" ref={titleRef}>
        <h1>{name || ' '}</h1>
        <p>{photos ? `${photos.length.toLocaleString()} รูป` : 'กำลังโหลด…'}</p>
      </div>

      {!photos && (
        <div className="grid" style={{ '--cols': cols } as React.CSSProperties}>
          {Array.from({ length: 18 }, (_, i) => (
            <div key={i} className="cell skeleton" />
          ))}
        </div>
      )}

      {photos && photos.length === 0 && (
        <div className="empty">
          <div className="empty-art">
            <IconImagePlus size={44} />
          </div>
          <h2>ยังไม่มีรูป</h2>
          <p>เลือกรูปจากเครื่อง แล้วกดอัปโหลด รูปจะถูกเข้ารหัสก่อนเก็บ</p>
          <button className="btn btn-primary btn-lg" onClick={() => uploader.current?.pick()}>
            <IconImagePlus size={20} /> เลือกรูป
          </button>
        </div>
      )}

      {photos && photos.length > 0 && (
        <PhotoGrid
          photos={photos}
          cols={cols}
          selecting={selecting}
          selected={selected}
          onTap={onTap}
          onLongPress={onLongPress}
        />
      )}

      {!selecting && !!photos?.length && (
        <button className="fab" onClick={() => uploader.current?.pick()}>
          <IconImagePlus size={22} />
          เพิ่มรูป
        </button>
      )}

      {selecting && (
        <nav className="toolbar">
          <button disabled={!selected.size} onClick={() => setExporting(selectedPhotos())}>
            <IconShare size={22} />
            <span>ส่งออก</span>
          </button>
          <button
            disabled={selected.size !== 1}
            onClick={async () => {
              const [p] = selectedPhotos();
              try {
                await setCover(id, p);
                toast('ตั้งเป็นรูปปกแล้ว', 'ok');
                exitSelect();
              } catch (e) {
                toast(errorText(e), 'error');
              }
            }}
          >
            <IconStar size={22} />
            <span>ตั้งเป็นปก</span>
          </button>
          <button className="danger" disabled={!selected.size} onClick={() => setToDelete(selectedPhotos())}>
            <IconTrash size={22} />
            <span>ลบ</span>
          </button>
        </nav>
      )}

      <Uploader albumId={id} ref={uploader} />

      <ExportSheet photos={exporting} albumName={name} onClose={() => setExporting(null)} />

      <Confirm
        open={!!toDelete}
        title={toDelete?.length === 1 ? 'ลบรูปนี้?' : `ลบ ${toDelete?.length ?? 0} รูป?`}
        message="ลบถาวรจากคลัง กู้คืนไม่ได้"
        confirmLabel="ลบ"
        danger
        busy={deleteBusy}
        onCancel={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          setDeleteBusy(true);
          try {
            viewer.close();
            await deletePhotos(
              id,
              toDelete.map((p) => p.id),
            );
            toast(`ลบแล้ว ${toDelete.length} รูป`, 'ok');
            setToDelete(null);
            exitSelect();
          } catch (e) {
            toast(errorText(e), 'error');
          } finally {
            setDeleteBusy(false);
          }
        }}
      />

      <ActionSheet
        open={menu}
        onClose={() => setMenu(false)}
        title={name}
        actions={[
          {
            label: 'เพิ่มรูป',
            icon: <IconImagePlus size={20} />,
            onSelect: () => uploader.current?.pick(),
          },
          {
            label: `มุมมอง: ${cols} คอลัมน์ → ${COLS[(COLS.indexOf(cols as 3) + 1) % COLS.length]}`,
            icon: <IconGrid size={20} />,
            onSelect: () => setCols(COLS[(COLS.indexOf(cols as 3) + 1) % COLS.length]),
          },
          {
            label: 'เปลี่ยนชื่ออัลบั้ม',
            icon: <IconPencil size={20} />,
            onSelect: () => {
              primeKeyboard();
              setRenaming(true);
            },
          },
          { label: 'ลบอัลบั้ม', icon: <IconTrash size={20} />, danger: true, onSelect: () => setDeletingAlbum(true) },
        ]}
      />

      <Prompt
        open={renaming}
        title="เปลี่ยนชื่ออัลบั้ม"
        initial={name}
        placeholder="ชื่ออัลบั้ม"
        confirmLabel="บันทึก"
        onCancel={() => setRenaming(false)}
        onSubmit={async (n) => {
          try {
            await renameAlbum(id, n);
            setRenaming(false);
          } catch (e) {
            toast(errorText(e), 'error');
          }
        }}
      />

      <Confirm
        open={deletingAlbum}
        title={`ลบอัลบั้ม “${name}”?`}
        message={`รูปทั้งหมด ${photos?.length ?? 0} รูปจะถูกลบถาวร กู้คืนไม่ได้`}
        confirmLabel="ลบอัลบั้ม"
        danger
        busy={deleteBusy}
        onCancel={() => setDeletingAlbum(false)}
        onConfirm={async () => {
          setDeleteBusy(true);
          try {
            await deleteAlbum(id);
            toast('ลบอัลบั้มแล้ว', 'ok');
            router.replace('/');
          } catch (e) {
            toast(errorText(e), 'error');
            setDeleteBusy(false);
          }
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------- grid

const PhotoGrid = memo(function PhotoGrid({
  photos,
  cols,
  selecting,
  selected,
  onTap,
  onLongPress,
}: {
  photos: Photo[];
  cols: number;
  selecting: boolean;
  selected: Set<string>;
  onTap: (id: string) => void;
  onLongPress: (id: string) => void;
}) {
  // One delegated handler set for the whole grid (cheap for thousands of cells).
  const press = useRef<{ id: string; x: number; y: number; timer: ReturnType<typeof setTimeout>; fired: boolean } | null>(
    null,
  );
  const pidOf = (t: EventTarget) => (t as Element).closest<HTMLElement>('[data-pid]')?.dataset.pid;

  const cancel = () => {
    if (press.current) clearTimeout(press.current.timer);
  };

  return (
    <div
      className="grid"
      style={{ '--cols': cols } as React.CSSProperties}
      onPointerDown={(e) => {
        const id = pidOf(e.target);
        if (!id) return;
        cancel();
        const p = {
          id,
          x: e.clientX,
          y: e.clientY,
          fired: false,
          timer: setTimeout(() => {
            p.fired = true;
            onLongPress(id);
          }, 450),
        };
        press.current = p;
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) clearTimeout(p.timer);
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        const id = pidOf(e.target);
        const fired = press.current?.fired;
        press.current = null;
        if (!id || fired) return;
        onTap(id);
      }}
    >
      {photos.map((p) => (
        <Cell key={p.id} photo={p} selecting={selecting} selected={selected.has(p.id)} />
      ))}
    </div>
  );
});

const Cell = memo(function Cell({ photo, selecting, selected }: { photo: Photo; selecting: boolean; selected: boolean }) {
  return (
    <button className={`cell ${selected ? 'sel' : ''}`} data-pid={photo.id} aria-pressed={selecting ? selected : undefined}>
      <PhotoTile photo={photo} />
      {selecting && <span className="check">{selected && <IconCheck size={14} strokeWidth={3.2} />}</span>}
    </button>
  );
});
