'use client';
import { useCallback, useEffect, useImperativeHandle, useReducer, useRef, useState, type Ref } from 'react';
import { errorText } from '@/lib/client/api';
import { processImage, type Processed } from '@/lib/client/image';
import { addPhoto } from '@/lib/client/store';
import { MAX_FILE_BYTES, uploadPhoto } from '@/lib/client/upload';
import { useWakeLock } from './hooks';
import { IconAlert, IconCheck, IconImagePlus, IconShield, IconX } from './icons';
import { Sheet, formatBytes, toast } from './ui';

interface Item {
  key: string;
  file: File;
  thumb?: string;
  proc?: Promise<Processed>;
  procFailed?: boolean;
  removed?: boolean;
  status: 'waiting' | 'uploading' | 'done' | 'error';
  progress: number;
  error?: string;
}

export interface UploaderHandle {
  /** Opens the photo picker. Call directly from a tap handler. */
  pick: () => void;
}

let seq = 0;

/**
 * Pick → review → upload. Each picked photo is pre-processed (thumb/preview) right away in
 * the background, so by the time "Upload" is tapped most of the work is done.
 */
export function Uploader({ albumId, ref }: { albumId: string; ref: Ref<UploaderHandle> }) {
  const input = useRef<HTMLInputElement>(null);
  const items = useRef<Item[]>([]);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const frame = useRef(0);

  // Progress events are frequent — coalesce re-renders to one per frame.
  const refresh = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      rerender();
    });
  }, []);

  useImperativeHandle(ref, () => ({ pick: () => input.current?.click() }), []);
  useWakeLock(uploading);

  useEffect(() => {
    if (!uploading) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [uploading]);

  const addFiles = useCallback(
    (files: File[]) => {
      for (const file of files) {
        const it: Item = { key: `u${++seq}`, file, status: 'waiting', progress: 0 };
        if (file.size > MAX_FILE_BYTES) {
          it.status = 'error';
          it.procFailed = true;
          it.error = 'ไฟล์ใหญ่เกิน 50MB';
        } else {
          // Sequential processing chain (one decode at a time keeps iPhone memory in check).
          const p = chain.current.then(async () => {
            if (it.removed) throw new Error('removed');
            const proc = await processImage(file);
            if (!it.removed) {
              it.thumb = URL.createObjectURL(proc.thumb);
              refresh();
            }
            return proc;
          });
          p.catch((e: Error) => {
            if (it.removed) return;
            it.status = 'error';
            it.procFailed = true;
            it.error = e.message;
            refresh();
          });
          it.proc = p;
          chain.current = p.catch(() => {});
        }
        items.current.push(it);
      }
      setOpen(true);
      refresh();
    },
    [refresh],
  );

  const reset = useCallback(() => {
    for (const it of items.current) {
      it.removed = true;
      if (it.thumb) URL.revokeObjectURL(it.thumb);
    }
    items.current = [];
    rerender();
  }, []);

  useEffect(() => reset, [reset]);

  const remove = (it: Item) => {
    it.removed = true;
    if (it.thumb) URL.revokeObjectURL(it.thumb);
    items.current = items.current.filter((x) => x !== it);
    if (!items.current.length) setOpen(false);
    rerender();
  };

  const start = async () => {
    const queue = items.current.filter((i) => !i.procFailed && i.status !== 'done');
    if (!queue.length) return;
    queue.forEach((i) => {
      i.status = 'waiting';
      i.progress = 0;
      i.error = undefined;
    });
    setUploading(true);
    let next = 0;
    const worker = async () => {
      while (next < queue.length) {
        const it = queue[next++];
        if (it.removed) continue;
        it.status = 'uploading';
        refresh();
        try {
          const proc = await it.proc!;
          const photo = await uploadPhoto(albumId, it.file, proc, (f) => {
            it.progress = f;
            refresh();
          });
          it.status = 'done';
          it.progress = 1;
          addPhoto(albumId, photo);
        } catch (e) {
          it.status = 'error';
          it.error = errorText(e);
        }
        refresh();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setUploading(false);

    const failed = items.current.filter((i) => i.status === 'error').length;
    const done = queue.filter((i) => i.status === 'done').length;
    if (!failed) {
      toast(`อัปโหลดและเข้ารหัสแล้ว ${done} รูป`, 'ok');
      setOpen(false);
      setTimeout(reset, 350);
    } else {
      toast(`อัปโหลดไม่สำเร็จ ${failed} รูป`, 'error');
      // keep only the failures on screen so they can be retried or removed
      items.current = items.current.filter((i) => {
        if (i.status === 'done' && i.thumb) URL.revokeObjectURL(i.thumb);
        return i.status !== 'done';
      });
      rerender();
    }
  };

  const list = items.current;
  const pendingCount = list.filter((i) => !i.procFailed && i.status !== 'done').length;
  const totalBytes = list.reduce((s, i) => s + i.file.size, 0);
  const doneCount = list.filter((i) => i.status === 'done').length;
  const overall = list.length ? list.reduce((s, i) => s + (i.procFailed ? 0 : i.progress), 0) / Math.max(1, pendingCount + doneCount) : 0;

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) addFiles(files);
        }}
      />
      <Sheet
        open={open}
        onClose={() => {
          if (uploading) return;
          setOpen(false);
          setTimeout(reset, 350);
        }}
        dismissible={!uploading}
        title="เพิ่มรูปเข้าอัลบั้ม"
        className="upload-sheet"
      >
        <div className="upload-summary">
          <span>
            เลือกแล้ว <b>{list.length}</b> รูป · {formatBytes(totalBytes)}
          </span>
          {!uploading && (
            <button className="link-btn" onClick={() => input.current?.click()}>
              + เลือกเพิ่ม
            </button>
          )}
        </div>

        <div className="upload-grid">
          {list.map((it) => (
            <div key={it.key} className={`up-item ${it.status}`}>
              {it.thumb ? <img src={it.thumb} alt="" /> : <div className="up-skeleton" />}
              {it.status === 'uploading' && (
                <div className="up-overlay">
                  <svg viewBox="0 0 36 36" className="ring">
                    <circle cx="18" cy="18" r="15" />
                    <circle cx="18" cy="18" r="15" style={{ strokeDashoffset: 94.25 * (1 - it.progress) }} />
                  </svg>
                </div>
              )}
              {it.status === 'done' && (
                <div className="up-overlay ok">
                  <IconCheck size={22} strokeWidth={3} />
                </div>
              )}
              {it.status === 'error' && (
                <div className="up-overlay err" title={it.error}>
                  <IconAlert size={20} />
                </div>
              )}
              {!uploading && it.status !== 'done' && (
                <button className="up-remove" onClick={() => remove(it)} aria-label="เอาออก">
                  <IconX size={14} strokeWidth={3} />
                </button>
              )}
            </div>
          ))}
          {!uploading && (
            <button className="up-add" onClick={() => input.current?.click()} aria-label="เลือกรูปเพิ่ม">
              <IconImagePlus size={26} />
            </button>
          )}
        </div>

        {list.some((i) => i.status === 'error') && !uploading && (
          <p className="upload-error">
            {list.find((i) => i.status === 'error')?.error} — แตะ ✕ เพื่อเอาออก หรือกดอัปโหลดเพื่อลองใหม่
          </p>
        )}

        {uploading ? (
          <div className="upload-progress">
            <div className="bar">
              <span style={{ width: `${Math.round(overall * 100)}%` }} />
            </div>
            <div className="muted small">
              กำลังเข้ารหัสและอัปโหลด {doneCount}/{pendingCount + doneCount} · อย่าปิดหน้านี้
            </div>
          </div>
        ) : (
          <div className="secure-note">
            <IconShield size={16} />
            รูปจะถูกเข้ารหัส AES-256 บนเครื่องนี้ก่อนส่ง เซิร์ฟเวอร์เก็บเป็นรหัสที่อ่านไม่ออก
          </div>
        )}

        <button className="btn btn-primary btn-block btn-lg" disabled={uploading || pendingCount === 0} onClick={start}>
          {uploading ? 'กำลังอัปโหลด…' : `อัปโหลด ${pendingCount} รูป`}
        </button>
      </Sheet>
    </>
  );
}
