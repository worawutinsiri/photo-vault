'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, api, errorText, onUnauthorized } from '@/lib/client/api';
import { clearKey, setKey } from '@/lib/client/crypto';
import { lockAfterMs } from '@/lib/client/prefs';
import { resetAll } from '@/lib/client/store';
import { uploadState } from '@/lib/client/upload';
import { IconAlert, IconLock } from './icons';
import { PinPad } from './PinPad';
import { Spinner, Toaster } from './ui';

const UNLOCK_FLAG = 'pv_unlocked';
// When the page went to the background. Kept in sessionStorage so it also counts
// when iOS throws the tab away and reloads it on return.
const HIDDEN_AT = 'pv_hidden_at';

const awayTooLong = () => {
  const at = Number(sessionStorage.getItem(HIDDEN_AT) || 0);
  return at > 0 && Date.now() - at >= lockAfterMs();
};

type Phase =
  | { kind: 'boot' }
  | { kind: 'setup' }
  | { kind: 'login'; lockedUntil: number | null }
  | { kind: 'ready' }
  | { kind: 'error'; title: string; detail?: string };

interface Vault {
  lock: () => void;
  driver: string;
}
const VaultCtx = createContext<Vault>({ lock: () => {}, driver: 'supabase' });
export const useVault = () => useContext(VaultCtx);

export function AppShell({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'boot' });
  const [driver, setDriver] = useState('supabase');
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const boot = useCallback(async () => {
    setPhase({ kind: 'boot' });
    if (!window.isSecureContext || !globalThis.crypto?.subtle) {
      setPhase({
        kind: 'error',
        title: 'ต้องเปิดผ่าน HTTPS',
        detail: 'การเข้ารหัสรูปต้องใช้การเชื่อมต่อที่ปลอดภัย (https:// หรือ localhost)',
      });
      return;
    }
    try {
      const resume = sessionStorage.getItem(UNLOCK_FLAG) === '1' && !awayTooLong();
      sessionStorage.removeItem(HIDDEN_AT);
      const s = await api<{
        needsSetup: boolean;
        authed: boolean;
        key?: string;
        lockedUntil: number | null;
        driver: string;
      }>(`/api/auth/status${resume ? '?resume=1' : ''}`);
      setDriver(s.driver);
      if (s.authed && s.key) {
        await setKey(s.key);
        setPhase({ kind: 'ready' });
        return;
      }
      sessionStorage.removeItem(UNLOCK_FLAG);
      setPhase(s.needsSetup ? { kind: 'setup' } : { kind: 'login', lockedUntil: s.lockedUntil });
    } catch (e) {
      const notConfigured = e instanceof ApiError && e.message === 'not_configured';
      setPhase({
        kind: 'error',
        title: notConfigured ? 'ยังตั้งค่าเซิร์ฟเวอร์ไม่ครบ' : 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้',
        detail: notConfigured ? (e as ApiError).data.detail : errorText(e),
      });
    }
  }, []);

  useEffect(() => {
    void boot();
  }, [boot]);

  const unlocked = useCallback(async (key: string) => {
    await setKey(key);
    sessionStorage.setItem(UNLOCK_FLAG, '1');
    setPhase({ kind: 'ready' });
  }, []);

  const wipe = useCallback((lockedUntil: number | null = null) => {
    sessionStorage.removeItem(UNLOCK_FLAG);
    clearKey();
    resetAll();
    setPhase({ kind: 'login', lockedUntil });
  }, []);

  const lock = useCallback(() => {
    void fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    wipe();
  }, [wipe]);

  // Session expired / PIN changed on another device.
  useEffect(
    () =>
      onUnauthorized(() => {
        if (phaseRef.current.kind === 'ready') wipe();
      }),
    [wipe],
  );

  // Auto-lock once the app has been in the background longer than the chosen
  // time (Settings → ล็อกอัตโนมัติ). Never mid-upload.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tryLock = () => {
      if (phaseRef.current.kind === 'ready' && uploadState.active === 0) lock();
    };
    const onVis = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'hidden') {
        sessionStorage.setItem(HIDDEN_AT, String(Date.now()));
        // Desktop browsers keep timers running in a background tab: lock there, so
        // the photos are already gone when the tab comes back. (iOS pauses JS: the
        // check on return below covers it.)
        timer = setTimeout(() => document.visibilityState === 'hidden' && tryLock(), lockAfterMs());
      } else {
        const expired = awayTooLong();
        sessionStorage.removeItem(HIDDEN_AT);
        if (expired) tryLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [lock]);

  let body: ReactNode;
  switch (phase.kind) {
    case 'boot':
      body = (
        <div className="splash">
          <BrandMark />
          <Spinner />
        </div>
      );
      break;
    case 'error':
      body = (
        <div className="splash">
          <div className="error-badge">
            <IconAlert size={30} />
          </div>
          <h2>{phase.title}</h2>
          {phase.detail && <p className="muted center">{phase.detail}</p>}
          <button className="btn btn-primary" onClick={() => void boot()}>
            ลองใหม่
          </button>
        </div>
      );
      break;
    case 'setup':
      body = <SetupScreen onUnlocked={unlocked} />;
      break;
    case 'login':
      body = <LoginScreen lockedUntil={phase.lockedUntil} onUnlocked={unlocked} />;
      break;
    case 'ready':
      body = <VaultCtx.Provider value={{ lock, driver }}>{children}</VaultCtx.Provider>;
      break;
  }

  return (
    <>
      {body}
      <Toaster />
    </>
  );
}

export function BrandMark({ size = 72 }: { size?: number }) {
  return (
    <div className="brand-mark" style={{ width: size, height: size, borderRadius: size * 0.28 }}>
      <IconLock size={size * 0.46} strokeWidth={2.2} />
    </div>
  );
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

const fmtWait = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function LoginScreen({
  lockedUntil,
  onUnlocked,
}: {
  lockedUntil: number | null;
  onUnlocked: (key: string) => Promise<void>;
}) {
  const [error, setError] = useState<string>();
  const [until, setUntil] = useState(lockedUntil);
  const now = useNow(!!until);
  const locked = !!until && until > now;

  const onComplete = useCallback(
    async (pin: string) => {
      try {
        const r = await api<{ key: string }>('/api/auth/login', { body: { pin } });
        await onUnlocked(r.key);
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) {
          const left = e.data.remaining as number;
          setError(left > 0 ? `PIN ไม่ถูกต้อง · ลองได้อีก ${left} ครั้ง` : 'PIN ไม่ถูกต้อง');
        } else if (e instanceof ApiError && e.status === 429) {
          setUntil(e.data.lockedUntil);
          setError('ใส่ผิดหลายครั้ง ระบบล็อกชั่วคราว');
        } else setError(errorText(e));
        return false;
      }
    },
    [onUnlocked],
  );

  return (
    <div className="lock-screen">
      <BrandMark size={56} />
      <PinPad
        title="ใส่รหัส PIN"
        subtitle={locked ? `ลองใหม่ได้ในอีก ${fmtWait(until! - now)}` : 'เพื่อเปิดคลังรูปของคุณ'}
        error={locked ? undefined : error}
        disabled={locked}
        onComplete={onComplete}
      />
    </div>
  );
}

function SetupScreen({ onUnlocked }: { onUnlocked: (key: string) => Promise<void> }) {
  const [first, setFirst] = useState<string | null>(null);
  const [error, setError] = useState<string>();

  const onComplete = useCallback(
    async (pin: string) => {
      if (!first) {
        setFirst(pin);
        setError(undefined);
        return;
      }
      if (pin !== first) {
        setFirst(null);
        setError('PIN ไม่ตรงกัน เริ่มใหม่อีกครั้ง');
        return false;
      }
      try {
        const r = await api<{ key: string }>('/api/auth/setup', { body: { pin } });
        await onUnlocked(r.key);
      } catch (e) {
        setFirst(null);
        setError(errorText(e));
        return false;
      }
    },
    [first, onUnlocked],
  );

  return (
    <div className="lock-screen">
      <BrandMark size={56} />
      <PinPad
        title={first ? 'ยืนยันรหัส PIN' : 'ตั้งรหัส PIN 6 หลัก'}
        subtitle={first ? 'ใส่รหัสเดิมอีกครั้ง' : 'ใช้รหัสนี้ทุกครั้งที่เปิดคลังรูป'}
        error={error}
        onComplete={onComplete}
      />
    </div>
  );
}
