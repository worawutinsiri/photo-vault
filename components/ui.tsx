'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// ---------------------------------------------------------------- mount/animate helper

function usePresence(open: boolean, ms = 300) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (open) {
      setMounted(true);
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(r);
    }
    setShown(false);
    const t = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(t);
  }, [open, ms]);
  return { mounted, shown };
}

let scrollLocks = 0;
function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    if (scrollLocks++ === 0) document.documentElement.classList.add('no-scroll');
    return () => {
      if (--scrollLocks === 0) document.documentElement.classList.remove('no-scroll');
    };
  }, [active]);
}

// ---------------------------------------------------------------- bottom sheet

export function Sheet({
  open,
  onClose,
  title,
  children,
  dismissible = true,
  className = '',
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  dismissible?: boolean;
  className?: string;
}) {
  const { mounted, shown } = usePresence(open);
  useScrollLock(mounted);
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; dy: number } | null>(null);

  if (!mounted) return null;

  // Swipe the grabber down to dismiss.
  const onPointerDown = (e: React.PointerEvent) => {
    if (!dismissible) return;
    drag.current = { y: e.clientY, dy: 0 };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current || !panel.current) return;
    drag.current.dy = Math.max(0, e.clientY - drag.current.y);
    panel.current.style.transition = 'none';
    panel.current.style.transform = `translateY(${drag.current.dy}px)`;
  };
  const onPointerUp = () => {
    if (!drag.current || !panel.current) return;
    const { dy } = drag.current;
    drag.current = null;
    panel.current.style.transition = '';
    panel.current.style.transform = '';
    if (dy > 90) onClose();
  };

  return createPortal(
    <div className={`layer ${shown ? 'show' : ''}`}>
      <div className="backdrop" onClick={dismissible ? onClose : undefined} />
      <div className={`sheet ${className}`} ref={panel} role="dialog" aria-modal="true">
        <div
          className="sheet-grab"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <span />
        </div>
        {title && <div className="sheet-title">{title}</div>}
        {children}
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------- action sheet

export interface Action {
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  onSelect: () => void;
}

export function ActionSheet({
  open,
  onClose,
  title,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  actions: Action[];
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="action-list">
        {actions.map((a) => (
          <button
            key={a.label}
            className={`action ${a.danger ? 'danger' : ''}`}
            onClick={() => {
              onClose();
              a.onSelect();
            }}
          >
            {a.icon}
            <span>{a.label}</span>
          </button>
        ))}
      </div>
      <button className="btn btn-ghost btn-block" onClick={onClose}>
        ยกเลิก
      </button>
    </Sheet>
  );
}

// ---------------------------------------------------------------- confirm

export function Confirm({
  open,
  title,
  message,
  confirmLabel,
  danger,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Sheet open={open} onClose={busy ? () => {} : onCancel} dismissible={!busy}>
      <div className="confirm">
        <h3>{title}</h3>
        {message && <p>{message}</p>}
      </div>
      <button className={`btn btn-block ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy} onClick={onConfirm}>
        {busy ? <span className="spinner sm" /> : confirmLabel}
      </button>
      <button className="btn btn-ghost btn-block" disabled={busy} onClick={onCancel}>
        ยกเลิก
      </button>
    </Sheet>
  );
}

// ---------------------------------------------------------------- prompt (text input)

/** Alert-style dialog near the top of the screen, so the iOS keyboard never covers it. */
export function Prompt({
  open,
  title,
  placeholder,
  initial = '',
  confirmLabel,
  onSubmit,
  onCancel,
}: {
  open: boolean;
  title: string;
  placeholder?: string;
  initial?: string;
  confirmLabel: string;
  onSubmit: (value: string) => Promise<void>;
  onCancel: () => void;
}) {
  const { mounted, shown } = usePresence(open, 220);
  useScrollLock(mounted);
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setValue(initial);
      setBusy(false);
      // focus synchronously-ish so iOS opens the keyboard
      setTimeout(() => input.current?.focus(), 30);
    }
  }, [open, initial]);

  if (!mounted) return null;
  const trimmed = value.trim();
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      await onSubmit(trimmed);
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className={`layer dialog-layer ${shown ? 'show' : ''}`}>
      <div className="backdrop" onClick={busy ? undefined : onCancel} />
      <form className="dialog" onSubmit={submit}>
        <h3>{title}</h3>
        <input
          ref={input}
          className="field"
          value={value}
          maxLength={80}
          placeholder={placeholder}
          enterKeyHint="done"
          autoComplete="off"
          onChange={(e) => setValue(e.target.value)}
        />
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            ยกเลิก
          </button>
          <button type="submit" className="btn btn-primary" disabled={!trimmed || busy}>
            {busy ? <span className="spinner sm" /> : confirmLabel}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------- toast

type ToastKind = 'ok' | 'error' | 'info';
interface ToastMsg {
  id: number;
  text: string;
  kind: ToastKind;
}
const toastListeners = new Set<(t: ToastMsg) => void>();
let toastId = 0;

export function toast(text: string, kind: ToastKind = 'info') {
  const t = { id: ++toastId, text, kind };
  toastListeners.forEach((l) => l(t));
}

export function Toaster() {
  const [items, setItems] = useState<ToastMsg[]>([]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const on = (t: ToastMsg) => {
      setItems((list) => [...list.slice(-2), t]);
      setTimeout(() => setItems((list) => list.filter((x) => x.id !== t.id)), 2800);
    };
    toastListeners.add(on);
    return () => void toastListeners.delete(on);
  }, []);
  if (!mounted) return null;
  return createPortal(
    <div className="toasts" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------- misc

/**
 * iOS only raises the keyboard for focus() calls made inside a tap. Call this in the tap
 * that opens a Prompt: it focuses a hidden input now, and the Prompt moves focus over.
 */
export function primeKeyboard() {
  let el = document.getElementById('kb-prime') as HTMLInputElement | null;
  if (!el) {
    el = document.createElement('input');
    el.id = 'kb-prime';
    el.setAttribute('aria-hidden', 'true');
    el.tabIndex = -1;
    el.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0;';
    document.body.appendChild(el);
  }
  el.focus({ preventScroll: true });
}

export function Spinner({ size = 'md' }: { size?: 'sm' | 'md' }) {
  return <span className={`spinner ${size}`} />;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
