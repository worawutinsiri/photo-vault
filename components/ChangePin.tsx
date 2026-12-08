'use client';
import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, api, errorText } from '@/lib/client/api';
import { IconX } from './icons';
import { PinPad } from './PinPad';
import { toast } from './ui';

/** Full-screen: current PIN → new PIN → confirm. */
export function ChangePin({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState<string | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string>();

  const onComplete = useCallback(
    async (pin: string) => {
      if (!current) {
        setCurrent(pin);
        setError(undefined);
        return;
      }
      if (!next) {
        if (pin === current) {
          setError('PIN ใหม่ต้องไม่ซ้ำกับ PIN เดิม');
          return false;
        }
        setNext(pin);
        setError(undefined);
        return;
      }
      if (pin !== next) {
        setNext(null);
        setError('PIN ใหม่ไม่ตรงกัน ใส่ PIN ใหม่อีกครั้ง');
        return false;
      }
      try {
        await api('/api/auth/change-pin', { body: { current, next } });
        toast('เปลี่ยนรหัส PIN แล้ว', 'ok');
        onClose();
      } catch (e) {
        setCurrent(null);
        setNext(null);
        setError(e instanceof ApiError && e.status === 403 ? 'PIN เดิมไม่ถูกต้อง' : errorText(e));
        return false;
      }
    },
    [current, next, onClose],
  );

  const title = !current ? 'ใส่ PIN ปัจจุบัน' : !next ? 'ตั้ง PIN ใหม่ 6 หลัก' : 'ยืนยัน PIN ใหม่';

  return createPortal(
    <div className="fullscreen lock-screen">
      <button className="icon-btn close-fs" onClick={onClose} aria-label="ปิด">
        <IconX />
      </button>
      <PinPad title={title} subtitle="เปลี่ยนรหัสสำหรับเข้าคลังรูป" error={error} onComplete={onComplete} />
    </div>,
    document.body,
  );
}
