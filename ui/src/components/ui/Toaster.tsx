import { useToastItems, type ToastTone } from '@/context/ToastContext';
import { cx } from '@/lib/format';
import { AlertIcon, CheckIcon, CloseIcon, InfoIcon } from './icons';
import { IconButton } from './Button';

const TONE: Record<ToastTone, string> = { success: 'border-success', error: 'border-error', info: 'border-info' };
const ICON: Record<ToastTone, typeof CheckIcon> = { success: CheckIcon, error: AlertIcon, info: InfoIcon };
const COLOR: Record<ToastTone, string> = { success: 'text-success', error: 'text-error', info: 'text-info' };

/** Polite live region for successes/info and an assertive one for errors, so screen readers announce each at the right urgency. */
export function Toaster() {
  const { toasts, dismiss } = useToastItems();
  const render = (tones: ToastTone[]) => toasts.filter((t) => tones.includes(t.tone)).map((t) => {
    const Icon = ICON[t.tone];
    return (
      <div key={t.id} className={cx('pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-md border border-l-4 border-text bg-surface-raised p-3 shadow-stamp motion-safe:animate-in motion-safe:slide-in-from-bottom-4 motion-safe:fade-in', TONE[t.tone])}>
        <Icon size={20} className={cx('mt-0.5 shrink-0', COLOR[t.tone])} />
        <p className="min-w-0 flex-1 py-0.5 text-sm text-text">{t.message}</p>
        {t.action && <button type="button" onClick={() => { t.action!.onClick(); dismiss(t.id); }} className="min-h-touch shrink-0 rounded px-2 text-sm font-semibold text-primary underline-offset-4 hover:underline">{t.action.label}</button>}
        <IconButton label="Dismiss notification" size="sm" onClick={() => dismiss(t.id)}><CloseIcon size={16} /></IconButton>
      </div>
    );
  });
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:items-end" data-testid="toaster">
      <div role="status" aria-live="polite" aria-atomic="false" className="flex w-full flex-col items-center gap-2 sm:items-end">{render(['success', 'info'])}</div>
      <div role="alert" aria-live="assertive" aria-atomic="false" className="flex w-full flex-col items-center gap-2 sm:items-end">{render(['error'])}</div>
    </div>
  );
}
