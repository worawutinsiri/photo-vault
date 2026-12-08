export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public data: Record<string, any> = {},
  ) {
    super(message);
  }
}

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();

/** Fired whenever the server says the session is gone (expired / PIN changed elsewhere). */
export function onUnauthorized(fn: Listener) {
  unauthorizedListeners.add(fn);
  return () => void unauthorizedListeners.delete(fn);
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('network', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) unauthorizedListeners.forEach((fn) => fn());
  if (!res.ok) throw new ApiError(data.error || res.statusText || 'error', res.status, data);
  return data as T;
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return 'เชื่อมต่อไม่ได้ ตรวจสอบอินเทอร์เน็ต';
    if (e.status === 413) return 'ไฟล์ใหญ่เกินไป (สูงสุด 50MB)';
    if (e.message === 'not_configured') return e.data.detail || 'เซิร์ฟเวอร์ยังตั้งค่าไม่ครบ';
    return `เกิดข้อผิดพลาด (${e.message})`;
  }
  return (e as Error)?.message || 'เกิดข้อผิดพลาด';
}
