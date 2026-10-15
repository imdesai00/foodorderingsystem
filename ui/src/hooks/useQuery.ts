import { useCallback, useEffect, useRef, useState } from 'react';

export interface QueryState<T> { data: T | undefined; error: unknown; loading: boolean; refetch: () => void }

interface Settled<T> { key: string; data: T | undefined; error: unknown }

/**
 * Minimal data hook: runs `fn` on mount and whenever `deps` change, ignores out-of-order responses and aborts on unmount.
 * Keeps the previous data visible while refetching (no flash back to a skeleton). `loading` is derived (a request is in
 * flight while the last settled key differs from the current one), so no state is set synchronously inside the effect.
 * Deps must be JSON-serialisable values (ids, strings, numbers).
 */
export function useQuery<T>(fn: (signal: AbortSignal) => Promise<T>, deps: readonly unknown[], opts: { enabled?: boolean } = {}): QueryState<T> {
  const enabled = opts.enabled ?? true;
  const [nonce, setNonce] = useState(0);
  const key = JSON.stringify([...deps, nonce]);
  const [settled, setSettled] = useState<Settled<T>>({ key: '', data: undefined, error: undefined });
  const fnRef = useRef(fn);
  useEffect(() => { fnRef.current = fn; });

  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    fnRef.current(ctrl.signal).then(
      (data) => { if (!ctrl.signal.aborted) setSettled({ key, data, error: undefined }); },
      (error: unknown) => { if (!ctrl.signal.aborted && (error as Error)?.name !== 'AbortError') setSettled((s) => ({ key, data: s.data, error })); },
    );
    return () => ctrl.abort();
  }, [enabled, key]);

  const refetch = useCallback(() => setNonce((n) => n + 1), []);
  const current = settled.key === key;
  return { data: settled.data, error: current ? settled.error : undefined, loading: enabled && !current, refetch };
}
