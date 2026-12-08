'use client';
import { useEffect, useState } from 'react';
import { errorText } from '@/lib/client/api';
import {
  canShareFiles,
  decryptOriginals,
  downloadBlob,
  exportZipName,
  shareFiles,
  zipFiles,
} from '@/lib/client/export';
import type { Photo } from '@/lib/client/store';
import { IconDownload, IconShare, IconShield } from './icons';
import { Sheet, formatBytes, toast } from './ui';

type State =
  | { phase: 'prep'; done: number; total: number }
  | { phase: 'ready'; files: File[] }
  | { phase: 'error'; message: string };

/**
 * Decrypts the selected originals on-device, then offers:
 *  - Save / Share  → iOS share sheet ("Save N Images" puts them in Photos)
 *  - ZIP           → one file with everything
 *  - single file download
 * Decrypting first, then asking for a tap, keeps iOS's "user gesture" rule happy.
 */
export function ExportSheet({
  photos,
  albumName,
  onClose,
}: {
  photos: Photo[] | null;
  albumName: string;
  onClose: () => void;
}) {
  const [state, setState] = useState<State>({ phase: 'prep', done: 0, total: 0 });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!photos?.length) {
      // Drop decrypted originals from memory once the sheet has slid away.
      const t = setTimeout(() => setState({ phase: 'prep', done: 0, total: 0 }), 350);
      return () => clearTimeout(t);
    }
    const ac = new AbortController();
    setState({ phase: 'prep', done: 0, total: photos.length });
    decryptOriginals(photos, (done, total) => setState({ phase: 'prep', done, total }), ac.signal)
      .then((files) => !ac.signal.aborted && setState({ phase: 'ready', files }))
      .catch((e) => !ac.signal.aborted && setState({ phase: 'error', message: errorText(e) }));
    return () => ac.abort();
  }, [photos]);

  const files = state.phase === 'ready' ? state.files : [];
  const total = files.reduce((s, f) => s + f.size, 0);
  const shareable = files.length > 0 && canShareFiles(files);

  const doShare = async () => {
    try {
      if (await shareFiles(files)) onClose();
    } catch (e) {
      toast(`แชร์ไม่สำเร็จ: ${errorText(e)}`, 'error');
    }
  };

  const doZip = async () => {
    setBusy(true);
    try {
      const zip = await zipFiles(files);
      downloadBlob(zip, exportZipName(albumName));
      toast('สร้างไฟล์ ZIP แล้ว', 'ok');
      onClose();
    } catch (e) {
      toast(`สร้าง ZIP ไม่สำเร็จ: ${errorText(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const doFile = () => {
    downloadBlob(files[0], files[0].name);
    onClose();
  };

  return (
    <Sheet open={!!photos} onClose={onClose} title={`ส่งออก ${photos?.length ?? 0} รูป`} className="export-sheet">
      {state.phase === 'prep' && (
        <div className="export-prep">
          <div className="bar">
            <span style={{ width: `${state.total ? (state.done / state.total) * 100 : 0}%` }} />
          </div>
          <p className="muted small">
            กำลังถอดรหัสไฟล์ต้นฉบับ {state.done}/{state.total}
          </p>
        </div>
      )}

      {state.phase === 'error' && <p className="upload-error">{state.message}</p>}

      {state.phase === 'ready' && (
        <>
          <p className="muted small center">
            พร้อมแล้ว {files.length} ไฟล์ · {formatBytes(total)} (ไฟล์ต้นฉบับ คุณภาพเต็ม)
          </p>
          <div className="export-actions">
            {shareable && (
              <button className="btn btn-primary btn-block btn-lg" onClick={doShare}>
                <IconShare size={20} />
                บันทึกลงแอปรูปภาพ / แชร์
              </button>
            )}
            {files.length === 1 && (
              <button className={`btn btn-block btn-lg ${shareable ? 'btn-tonal' : 'btn-primary'}`} onClick={doFile}>
                <IconDownload size={20} />
                ดาวน์โหลดไฟล์
              </button>
            )}
            <button
              className={`btn btn-block btn-lg ${shareable || files.length === 1 ? 'btn-tonal' : 'btn-primary'}`}
              onClick={doZip}
              disabled={busy}
            >
              <IconDownload size={20} />
              {busy ? 'กำลังสร้าง ZIP…' : `ดาวน์โหลดเป็น ZIP (${files.length} ไฟล์)`}
            </button>
          </div>
          {shareable && (
            <p className="hint">
              บน iPhone: กด “บันทึกลงแอปรูปภาพ” แล้วเลือก <b>บันทึก {files.length} ภาพ</b> (Save Images)
            </p>
          )}
        </>
      )}

      <div className="secure-note">
        <IconShield size={16} />
        ไฟล์ถูกถอดรหัสบนเครื่องนี้เท่านั้น
      </div>
      <button className="btn btn-ghost btn-block" onClick={onClose}>
        ปิด
      </button>
    </Sheet>
  );
}
