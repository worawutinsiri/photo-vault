'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { IconDelete } from './icons';

const KEYS: Array<[string, string]> = [
  ['1', ''],
  ['2', 'ABC'],
  ['3', 'DEF'],
  ['4', 'GHI'],
  ['5', 'JKL'],
  ['6', 'MNO'],
  ['7', 'PQRS'],
  ['8', 'TUV'],
  ['9', 'WXYZ'],
];

/**
 * 6-digit PIN keypad. `onComplete` resolves `false` to reject (shake + clear),
 * anything else accepts (clear for the next step).
 */
export function PinPad({
  title,
  subtitle,
  error,
  disabled,
  onComplete,
  footer,
}: {
  title: string;
  subtitle?: ReactNode;
  error?: ReactNode;
  disabled?: boolean;
  onComplete: (pin: string) => Promise<boolean | void>;
  footer?: ReactNode;
}) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  const pinRef = useRef('');
  pinRef.current = pin;

  const submit = useCallback(
    async (value: string) => {
      setBusy(true);
      try {
        const ok = await onComplete(value);
        if (ok === false) {
          setShake(true);
          setTimeout(() => setShake(false), 450);
        }
      } finally {
        setPin('');
        setBusy(false);
      }
    },
    [onComplete],
  );

  const press = useCallback(
    (d: string) => {
      if (disabled || busy) return;
      const cur = pinRef.current;
      if (cur.length >= 6) return;
      const next = cur + d;
      setPin(next);
      if (next.length === 6) setTimeout(() => submit(next), 120); // let the last dot fill first
    },
    [busy, disabled, submit],
  );

  const back = useCallback(() => {
    if (disabled || busy) return;
    setPin((p) => p.slice(0, -1));
  }, [busy, disabled]);

  // Hardware keyboard (desktop / iPad).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, back]);

  return (
    <div className={`pinpad ${disabled ? 'disabled' : ''}`}>
      <div className="pin-head">
        <h1>{title}</h1>
        <div className="pin-sub">{subtitle}</div>
      </div>
      <div className={`pin-dots ${shake ? 'shake' : ''} ${busy ? 'busy' : ''}`} aria-label={`ใส่แล้ว ${pin.length} จาก 6 หลัก`}>
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className={i < pin.length ? 'on' : ''} />
        ))}
      </div>
      <div className="pin-error" role="alert">
        {error}
      </div>
      <div className="keys">
        {KEYS.map(([d, letters]) => (
          <button key={d} className="key" onClick={() => press(d)} disabled={disabled} aria-label={d}>
            <span className="num">{d}</span>
            <span className="abc">{letters}</span>
          </button>
        ))}
        <div className="key-slot">{footer}</div>
        <button className="key" onClick={() => press('0')} disabled={disabled} aria-label="0">
          <span className="num">0</span>
        </button>
        <button
          className={`key key-flat ${pin.length ? '' : 'invisible'}`}
          onClick={back}
          disabled={disabled}
          aria-label="ลบ"
        >
          <IconDelete size={28} />
        </button>
      </div>
    </div>
  );
}
