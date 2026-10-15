import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/lib/format';
import { Button } from './Button';
import { IconButton } from './Button';
import { CloseIcon } from './icons';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), summary';
const focusables = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true');

let scrollLocks = 0;
let inertCount = 0;
/** Open dialogs, topmost last. Escape closes only the topmost. */
const dialogStack: symbol[] = [];

/** Locks page scroll and makes the app root inert while any overlay is open (reference counted for nested overlays). */
function lockPage(): () => void {
  const root = document.getElementById('root');
  scrollLocks++;
  inertCount++;
  if (scrollLocks === 1) document.documentElement.style.overflow = 'hidden';
  root?.setAttribute('inert', '');
  root?.setAttribute('aria-hidden', 'true');
  return () => {
    scrollLocks--;
    inertCount--;
    if (scrollLocks === 0) document.documentElement.style.overflow = '';
    if (inertCount === 0) { root?.removeAttribute('inert'); root?.removeAttribute('aria-hidden'); }
  };
}

/** Traps Tab inside `ref`, moves focus in on open, and returns it to the previously focused element on close. */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean, initialFocus?: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!active || !ref.current) return;
    const root = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    // Prefer an explicit target, then the first control in the dialog BODY (not its header Close button), then the dialog itself.
    const body = root.querySelector<HTMLElement>('[data-dialog-body]');
    const target = initialFocus?.current ?? root.querySelector<HTMLElement>('[data-autofocus]') ?? (body ? focusables(body)[0] : undefined) ?? (body ? root : (focusables(root)[0] ?? root));
    target.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = focusables(root);
      if (items.length === 0) { e.preventDefault(); root.focus(); return; }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === root)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    root.addEventListener('keydown', onKey);
    return () => { root.removeEventListener('keydown', onKey); previous?.focus?.({ preventScroll: true }); };
  }, [active, ref, initialFocus]);
}

export type DialogVariant = 'modal' | 'drawer-right' | 'drawer-left' | 'sheet';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Hide the visible heading but keep it as the accessible name. */
  hideTitle?: boolean;
  description?: string;
  variant?: DialogVariant;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  closeOnBackdrop?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
  className?: string;
}

const PANEL: Record<DialogVariant, string> = {
  modal: 'm-auto w-full rounded-lg motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95',
  'drawer-right': 'ml-auto h-full w-full max-w-md rounded-l-lg motion-safe:animate-in motion-safe:slide-in-from-right',
  'drawer-left': 'mr-auto h-full w-full max-w-sm rounded-r-lg motion-safe:animate-in motion-safe:slide-in-from-left',
  sheet: 'mt-auto w-full rounded-t-lg max-h-[90dvh] motion-safe:animate-in motion-safe:slide-in-from-bottom',
};
const SIZE = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' };

/** Shared implementation of Modal, Drawer and Sheet: role=dialog, labelled, focus-trapped, Escape/backdrop to close, page inert behind it. */
export function Dialog({ open, onClose, title, hideTitle, description, variant = 'modal', children, footer, size = 'md', closeOnBackdrop = true, initialFocus, className }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useFocusTrap(ref, open, initialFocus);
  useEffect(() => {
    if (!open) return;
    const unlock = lockPage();
    const me = Symbol('dialog');
    dialogStack.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && dialogStack[dialogStack.length - 1] === me) { e.stopPropagation(); onCloseRef.current(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); dialogStack.splice(dialogStack.indexOf(me), 1); unlock(); };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className={cx('fixed inset-0 z-50 flex', variant === 'modal' && 'items-center justify-center p-4')} data-dialog-root>
      <div className="absolute inset-0 bg-overlay motion-safe:animate-in motion-safe:fade-in" aria-hidden="true" onMouseDown={closeOnBackdrop ? onClose : undefined} data-testid="dialog-backdrop" />
      <div
        ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={description ? descId : undefined} tabIndex={-1}
        className={cx('relative z-10 outline-none flex max-h-full flex-col overflow-hidden bg-surface-raised text-text shadow-3', PANEL[variant], variant === 'modal' && SIZE[size], className)}
      >
        <header className={cx('flex items-start justify-between gap-4 border-b border-border px-5 py-4', hideTitle && 'sr-only')}>
          <div>
            <h2 id={titleId} className="text-xl">{title}</h2>
            {description && <p id={descId} className="mt-1 text-sm text-text-muted">{description}</p>}
          </div>
          {!hideTitle && <IconButton label="Close" size="sm" onClick={onClose}><CloseIcon size={18} /></IconButton>}
        </header>
        {hideTitle && <IconButton label="Close" size="sm" onClick={onClose} className="absolute right-3 top-3 z-20 bg-surface-raised/90"><CloseIcon size={18} /></IconButton>}
        <div data-dialog-body className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="border-t border-border bg-surface px-5 py-4">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

type Preset = Omit<DialogProps, 'variant'>;
export const Modal = (p: Preset) => <Dialog variant="modal" {...p} />;
export const Drawer = ({ side = 'right', ...p }: Preset & { side?: 'left' | 'right' }) => <Dialog variant={side === 'left' ? 'drawer-left' : 'drawer-right'} {...p} />;
/** Bottom sheet, intended for small screens. */
export const Sheet = (p: Preset) => <Dialog variant="sheet" {...p} />;

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}
/** Destructive actions use this. Focus starts on Cancel so Enter never destroys by accident. */
export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'danger', loading, onConfirm, onCancel }: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={open} onClose={onCancel} title={title} size="sm" initialFocus={cancelRef}
      footer={<div className="flex justify-end gap-3"><Button ref={cancelRef} variant="secondary" onClick={onCancel}>{cancelLabel}</Button><Button variant={tone === 'danger' ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>{confirmLabel}</Button></div>}>
      <p className="text-text">{message}</p>
    </Dialog>
  );
}
