'use client';
import { useRouter } from 'next/navigation';
import { memo, useEffect, useRef, useState } from 'react';
import { errorText } from '@/lib/client/api';
import {
  albumsAtom,
  createAlbum,
  deleteAlbum,
  loadAlbum,
  loadAlbums,
  renameAlbum,
  useAtom,
  type Album,
} from '@/lib/client/store';
import { COVER_MODES, LOCK_MINUTES, lockLabel, prefsAtom, setPrefs, type CoverMode } from '@/lib/client/prefs';
import { AlbumCover, BlurArt, FolderArt, albumHue } from './AlbumCover';
import { useVault } from './AppShell';
import { ChangePin } from './ChangePin';
import { useCompact } from './hooks';
import {
  IconClock,
  IconGear,
  IconImages,
  IconKey,
  IconLock,
  IconMore,
  IconPencil,
  IconPlus,
  IconShield,
  IconTrash,
} from './icons';
import { ActionSheet, Confirm, Prompt, Sheet, primeKeyboard, toast } from './ui';
import { markFromList } from './nav';

export default function AlbumsPage() {
  const albums = useAtom(albumsAtom);
  const prefs = useAtom(prefsAtom);
  const router = useRouter();
  const { lock, driver } = useVault();
  const titleRef = useRef<HTMLDivElement>(null);
  const compact = useCompact(titleRef);

  const [error, setError] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [menuFor, setMenuFor] = useState<Album | null>(null);
  const [renaming, setRenaming] = useState<Album | null>(null);
  const [deleting, setDeleting] = useState<Album | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [settings, setSettings] = useState(false);
  const [changePin, setChangePin] = useState(false);

  useEffect(() => {
    loadAlbums().then(
      () => setError(undefined),
      (e) => setError(errorText(e)),
    );
  }, []);

  const openAlbum = (id: string) => {
    markFromList();
    router.push(`/a/${id}`);
  };

  const totalPhotos = albums?.reduce((s, a) => s + a.count, 0) ?? 0;

  return (
    <div className="page">
      <header className={`topbar ${compact ? 'compact' : ''}`}>
        <button className="icon-btn" onClick={lock} aria-label="ล็อก">
          <IconLock size={22} />
        </button>
        <div className="topbar-title">อัลบั้ม</div>
        <div className="topbar-actions">
          <button className="icon-btn" onClick={() => setSettings(true)} aria-label="ตั้งค่า">
            <IconGear size={22} />
          </button>
          <button
            className="icon-btn accent"
            onClick={() => {
              primeKeyboard();
              setCreating(true);
            }}
            aria-label="สร้างอัลบั้ม"
          >
            <IconPlus size={24} />
          </button>
        </div>
      </header>

      <div className="large-title" ref={titleRef}>
        <h1>อัลบั้ม</h1>
        <p>
          {albums ? `${albums.length} อัลบั้ม · ${totalPhotos.toLocaleString()} รูป` : 'กำลังโหลด…'}
          <span className="badge">
            <IconShield size={12} /> เข้ารหัส
          </span>
        </p>
      </div>

      {error && !albums && (
        <div className="empty">
          <p>{error}</p>
          <button className="btn btn-tonal" onClick={() => loadAlbums().catch((e) => setError(errorText(e)))}>
            ลองใหม่
          </button>
        </div>
      )}

      {!albums && !error && (
        <div className="albums">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="album-card skeleton">
              <div className="album-cover" />
              <div className="sk-line" />
              <div className="sk-line short" />
            </div>
          ))}
        </div>
      )}

      {albums && albums.length === 0 && (
        <div className="empty">
          <div className="empty-art">
            <IconImages size={44} />
          </div>
          <h2>ยังไม่มีอัลบั้ม</h2>
          <p>สร้างอัลบั้มแรก แล้วเพิ่มรูปเข้าไป รูปทุกรูปจะถูกเข้ารหัสก่อนเก็บ</p>
          <button
            className="btn btn-primary btn-lg"
            onClick={() => {
              primeKeyboard();
              setCreating(true);
            }}
          >
            <IconPlus size={20} /> สร้างอัลบั้ม
          </button>
        </div>
      )}

      {albums && albums.length > 0 && (
        <div className="albums">
          {albums.map((a) => (
            <AlbumCard key={a.id} album={a} mode={prefs.cover} onOpen={openAlbum} onMenu={setMenuFor} />
          ))}
        </div>
      )}

      <Prompt
        open={creating}
        title="อัลบั้มใหม่"
        placeholder="ชื่ออัลบั้ม"
        confirmLabel="สร้าง"
        onCancel={() => setCreating(false)}
        onSubmit={async (name) => {
          try {
            const id = await createAlbum(name);
            setCreating(false);
            openAlbum(id);
          } catch (e) {
            toast(errorText(e), 'error');
          }
        }}
      />

      <Prompt
        open={!!renaming}
        title="เปลี่ยนชื่ออัลบั้ม"
        placeholder="ชื่ออัลบั้ม"
        initial={renaming?.name}
        confirmLabel="บันทึก"
        onCancel={() => setRenaming(null)}
        onSubmit={async (name) => {
          try {
            await renameAlbum(renaming!.id, name);
            setRenaming(null);
          } catch (e) {
            toast(errorText(e), 'error');
          }
        }}
      />

      <ActionSheet
        open={!!menuFor}
        onClose={() => setMenuFor(null)}
        title={menuFor?.name}
        actions={[
          {
            label: 'เปลี่ยนชื่อ',
            icon: <IconPencil size={20} />,
            onSelect: () => {
              primeKeyboard();
              setRenaming(menuFor);
            },
          },
          { label: 'ลบอัลบั้ม', icon: <IconTrash size={20} />, danger: true, onSelect: () => setDeleting(menuFor) },
        ]}
      />

      <Confirm
        open={!!deleting}
        title={`ลบอัลบั้ม “${deleting?.name ?? ''}”?`}
        message={`รูปทั้งหมด ${deleting?.count ?? 0} รูปในอัลบั้มนี้จะถูกลบถาวร กู้คืนไม่ได้`}
        confirmLabel="ลบอัลบั้ม"
        danger
        busy={deleteBusy}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          setDeleteBusy(true);
          try {
            await deleteAlbum(deleting!.id);
            toast('ลบอัลบั้มแล้ว', 'ok');
            setDeleting(null);
          } catch (e) {
            toast(errorText(e), 'error');
          } finally {
            setDeleteBusy(false);
          }
        }}
      />

      <Sheet open={settings} onClose={() => setSettings(false)} title="ตั้งค่า">
        <section className="set-group">
          <h3 className="set-label">
            <IconImages size={15} /> หน้าปกอัลบั้ม
          </h3>
          <div className="choices" role="radiogroup" aria-label="หน้าปกอัลบั้ม">
            {COVER_MODES.map((m) => (
              <button
                key={m}
                role="radio"
                aria-checked={prefs.cover === m}
                className={`choice ${prefs.cover === m ? 'on' : ''}`}
                onClick={() => setPrefs({ cover: m })}
              >
                <span className="choice-art">
                  <CoverPreview mode={m} sample={albums?.find((a) => a.cover) ?? albums?.[0]} />
                </span>
                <span>{COVER_TEXT[m].label}</span>
              </button>
            ))}
          </div>
          <p className="set-hint">{COVER_TEXT[prefs.cover].hint}</p>
        </section>

        <section className="set-group">
          <h3 className="set-label">
            <IconClock size={15} /> ล็อกอัตโนมัติ
          </h3>
          <div
            className="seg"
            role="radiogroup"
            aria-label="ล็อกอัตโนมัติ"
            style={
              {
                '--n': LOCK_MINUTES.length,
                '--i': Math.max(0, (LOCK_MINUTES as readonly number[]).indexOf(prefs.lockMin)),
              } as React.CSSProperties
            }
          >
            {LOCK_MINUTES.map((m) => (
              <button key={m} role="radio" aria-checked={prefs.lockMin === m} onClick={() => setPrefs({ lockMin: m })}>
                {lockLabel(m)}
              </button>
            ))}
          </div>
          <p className="set-hint">
            ล็อกเมื่อสลับไปแอปหรือแท็บอื่นนานเกิน {lockLabel(prefs.lockMin)} (ไม่ล็อกระหว่างอัปโหลด)
          </p>
        </section>

        <div className="action-list">
          <button
            className="action"
            onClick={() => {
              setSettings(false);
              setChangePin(true);
            }}
          >
            <IconKey size={20} />
            <span>เปลี่ยนรหัส PIN</span>
          </button>
          <button className="action" onClick={lock}>
            <IconLock size={20} />
            <span>ล็อกทันที</span>
          </button>
        </div>
        <dl className="info-list">
          <div>
            <dt>การเข้ารหัส</dt>
            <dd>AES-256-GCM บนอุปกรณ์</dd>
          </div>
          <div>
            <dt>ที่เก็บข้อมูล</dt>
            <dd>{driver === 'local' ? 'Local (โหมดพัฒนา)' : 'Supabase Storage'}</dd>
          </div>
          <div>
            <dt>จำนวนรูปทั้งหมด</dt>
            <dd>{totalPhotos.toLocaleString()} รูป</dd>
          </div>
        </dl>
      </Sheet>

      {changePin && <ChangePin onClose={() => setChangePin(false)} />}
    </div>
  );
}

const AlbumCard = memo(function AlbumCard({
  album,
  mode,
  onOpen,
  onMenu,
}: {
  album: Album;
  mode: CoverMode;
  onOpen: (id: string) => void;
  onMenu: (a: Album) => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);

  const startPress = () => {
    longPressed.current = false;
    void loadAlbum(album.id).catch(() => {}); // prefetch while the finger is down
    timer.current = setTimeout(() => {
      longPressed.current = true;
      onMenu(album);
    }, 480);
  };
  const cancelPress = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  return (
    <div className="album-card">
      <button
        className="album-cover"
        onPointerDown={startPress}
        onPointerUp={cancelPress}
        onPointerLeave={cancelPress}
        onPointerCancel={cancelPress}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => !longPressed.current && onOpen(album.id)}
        aria-label={`เปิดอัลบั้ม ${album.name}`}
      >
        <AlbumCover mode={mode} albumId={album.id} cover={album.cover} filled={album.count > 0} />
      </button>
      <div className="album-meta">
        <div className="album-text" onClick={() => onOpen(album.id)}>
          <div className="album-name">{album.name}</div>
          <div className="album-count">{album.count.toLocaleString()} รูป</div>
        </div>
        <button className="icon-btn sm" onClick={() => onMenu(album)} aria-label="ตัวเลือกอัลบั้ม">
          <IconMore size={20} />
        </button>
      </div>
    </div>
  );
});

const COVER_TEXT: Record<CoverMode, { label: string; hint: string }> = {
  folder: { label: 'โฟลเดอร์', hint: 'แสดงเป็นไอคอนโฟลเดอร์ ไม่เปิดรูปใดๆ บนหน้าแรก' },
  blur: { label: 'เบลอ', hint: 'เห็นแค่โทนสีของรูปปกแบบเบลอ ไม่โหลดรูปจริง' },
  photo: { label: 'รูปปก', hint: 'แสดงรูปปกของแต่ละอัลบั้มตามจริง' },
};

/**
 * Settings preview. Folder/blur use a real album's tint/colours; "photo" stays a
 * generic picture so opening Settings never reveals a photo the user chose to hide.
 */
function CoverPreview({ mode, sample }: { mode: CoverMode; sample?: Album }) {
  if (mode === 'folder') return <FolderArt hue={sample ? albumHue(sample.id) : 258} filled />;
  if (mode === 'blur') return <BlurArt photo={sample?.cover ?? null} small />;
  return (
    <div className="album-empty photo-demo">
      <IconImages size={26} />
    </div>
  );
}
