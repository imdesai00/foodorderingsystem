import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery, type QueryState } from '@/hooks/useQuery';

/** Runs `cb` every `ms` while the tab is visible, and once when it becomes visible again after being hidden. */
export function usePolling(cb: () => void, ms = 30_000, enabled = true): void {
  const ref = useRef(cb);
  useEffect(() => { ref.current = cb; });
  useEffect(() => {
    if (!enabled) return;
    let hiddenAt = 0;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') ref.current(); }, ms);
    const onVis = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > ms) { hiddenAt = 0; ref.current(); }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [ms, enabled]);
}

export interface PolledQuery<T> extends Omit<QueryState<T>, 'loading'> {
  /** True only for the first load or a filter change with nothing to show: render a skeleton. */
  loading: boolean;
  /** A background refresh is running over data already on screen: never replace the table with a skeleton for this. */
  refreshing: boolean;
}

/** `useQuery` that re-fetches every 30 s while visible and keeps showing the current rows during refreshes. */
export function usePolledQuery<T>(fn: (signal: AbortSignal) => Promise<T>, deps: readonly unknown[], opts: { enabled?: boolean; intervalMs?: number } = {}): PolledQuery<T> {
  const q = useQuery(fn, deps, opts);
  usePolling(q.refetch, opts.intervalMs ?? 30_000, opts.enabled ?? true);
  return { data: q.data, error: q.error, refetch: q.refetch, loading: q.loading && q.data === undefined, refreshing: q.loading && q.data !== undefined };
}

type Shape = Record<string, string>;

/**
 * Filters kept in the URL (shareable, survives reload and Back). `defaults` define the keys; a value equal to its default is
 * omitted from the URL. Changing any key other than `page` resets `page` to 1.
 */
export function useUrlState<T extends Shape>(defaults: T): [T, (patch: Partial<T>) => void] {
  const [params, setParams] = useSearchParams();
  // Callers pass an object literal, so key the memo on its content rather than its identity.
  const sig = JSON.stringify(defaults);
  const base = useMemo(() => JSON.parse(sig) as T, [sig]);
  const state = { ...base } as Shape;
  for (const k of Object.keys(base)) state[k] = params.get(k) ?? base[k]!;
  const set = useCallback((patch: Partial<T>) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === base[k] || v === '') next.delete(k); else next.set(k, v as string);
      }
      if (!('page' in patch)) next.delete('page');
      return next;
    }, { replace: true });
  }, [setParams, base]);
  return [state as T, set];
}

/** Page number from a URL-state string. */
export const pageOf = (s: string): number => Math.max(1, Number.parseInt(s, 10) || 1);

const isTyping = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
};

/**
 * Keyboard shortcuts. A binding is a single key ("/", "?") or a two-key sequence ("g o"). Ignored while typing,
 * while a modifier is held, and while a dialog is open.
 */
export function useShortcuts(bindings: Record<string, () => void>): void {
  const ref = useRef(bindings);
  useEffect(() => { ref.current = bindings; });
  useEffect(() => {
    let pending = '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const seq = pending ? `${pending} ${e.key}` : e.key;
      const exact = ref.current[seq];
      if (exact) { e.preventDefault(); pending = ''; clearTimeout(timer); exact(); return; }
      clearTimeout(timer);
      if (!pending && Object.keys(ref.current).some((b) => b.startsWith(`${e.key} `))) {
        pending = e.key;
        timer = setTimeout(() => { pending = ''; }, 1200);
      } else pending = '';
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); clearTimeout(timer); };
  }, []);
}
