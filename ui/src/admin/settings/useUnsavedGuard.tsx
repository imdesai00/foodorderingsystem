import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { ConfirmDialog } from '@/components/ui';

/**
 * Unsaved-changes protection. The app mounts a classic <BrowserRouter> (not a data router), where react-router's `useBlocker`
 * is unavailable, so in-app navigation is guarded here instead: clicks on internal links are intercepted while `dirty`, and
 * `guard(action)` lets screens confirm their own transitions (tab switches). `beforeunload` covers reload/close/external links.
 */
export function useUnsavedGuard(dirty: boolean, opts: { title?: string; message?: string } = {}): { dialog: ReactNode; guard: (action: () => void) => void } {
  const navigate = useNavigate();
  const [pending, setPending] = useState<(() => void) | null>(null);
  const dirtyRef = useRef(dirty);
  useEffect(() => { dirtyRef.current = dirty; });

  useEffect(() => {
    if (!dirty) return;
    const onBefore = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, [dirty]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Same page (including in-page anchors such as the settings section nav) is not leaving.
      if (url.pathname + url.search === window.location.pathname + window.location.search) return;
      const to = url.pathname + url.search + url.hash;
      e.preventDefault();
      e.stopPropagation();
      setPending(() => () => navigate(to));
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [navigate]);

  const guard = useCallback((action: () => void) => {
    if (dirtyRef.current) setPending(() => action); else action();
  }, []);

  const dialog = (
    <ConfirmDialog
      open={pending !== null} title={opts.title ?? 'Discard unsaved changes?'} tone="danger" confirmLabel="Discard changes" cancelLabel="Keep editing"
      message={opts.message ?? 'You have changes that have not been saved. If you leave now they will be lost.'}
      onCancel={() => setPending(null)}
      onConfirm={() => { const go = pending; setPending(null); go?.(); }}
    />
  );
  return { dialog, guard };
}
