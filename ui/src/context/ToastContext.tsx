import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

export type ToastTone = 'success' | 'error' | 'info';
export interface ToastAction { label: string; onClick: () => void }
export interface ToastItem { id: number; tone: ToastTone; message: string; action?: ToastAction }

interface ToastApi {
  show(message: string, opts?: { tone?: ToastTone; action?: ToastAction; durationMs?: number }): number;
  success(message: string, opts?: { action?: ToastAction; durationMs?: number }): number;
  error(message: string, opts?: { action?: ToastAction; durationMs?: number }): number;
  info(message: string, opts?: { action?: ToastAction; durationMs?: number }): number;
  dismiss(id: number): void;
}
interface Value { toasts: ToastItem[]; api: ToastApi }
const Ctx = createContext<Value | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
    setToasts((all) => all.filter((x) => x.id !== id));
  }, []);

  const show = useCallback<ToastApi['show']>((message, opts = {}) => {
    const id = next.current++;
    setToasts((all) => [...all.slice(-3), { id, tone: opts.tone ?? 'info', message, action: opts.action }]);
    timers.current.set(id, setTimeout(() => dismiss(id), opts.durationMs ?? (opts.action ? 7000 : 5000)));
    return id;
  }, [dismiss]);

  const api = useMemo<ToastApi>(() => ({
    show, dismiss,
    success: (m, o) => show(m, { ...o, tone: 'success' }),
    error: (m, o) => show(m, { ...o, tone: 'error' }),
    info: (m, o) => show(m, { ...o, tone: 'info' }),
  }), [show, dismiss]);

  const value = useMemo(() => ({ toasts, api }), [toasts, api]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useToast(): ToastApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useToast must be used inside ToastProvider');
  return v.api;
}
export function useToastItems(): { toasts: ToastItem[]; dismiss: (id: number) => void } {
  const v = useContext(Ctx);
  if (!v) throw new Error('useToastItems must be used inside ToastProvider');
  return { toasts: v.toasts, dismiss: v.api.dismiss };
}
