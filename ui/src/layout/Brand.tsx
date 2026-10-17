import { useEffect, useState } from 'react';
import { ImageWithPlaceholder } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { cx } from '@/lib/format';
import { kitchenStatus, type KitchenStatus } from '@/lib/kitchenStatus';

/** The ladle mark: a bowl and a long handle, drawn in currentColor with a tomato drop. Decorative; the name next to it is the label. */
export function LadleMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false" className={className}>
      <path d="M5 21h22a11 11 0 0 1-22 0Z" fill="currentColor" />
      <path d="M27 21 35.5 6.5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" fill="none" />
      <circle cx="16" cy="13.5" r="2.6" className="fill-primary" />
    </svg>
  );
}

/** Owner's uploaded logo when there is one, otherwise the ladle mark; the business name always comes from settings. */
export function Brand({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const s = useSettings();
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {s.logo
        ? <ImageWithPlaceholder media={s.logo} alt="" priority sizes="40px" className={cx('rounded-sm', size === 'lg' ? 'h-12 w-12' : 'h-9 w-9')} />
        : <LadleMark size={size === 'lg' ? 44 : 30} className="shrink-0 text-text" />}
      <span className={cx('font-display leading-none tracking-tight', size === 'lg' ? 'text-5xl' : 'truncate py-1 text-2xl sm:text-[1.75rem]')}>{s.businessName}</span>
    </span>
  );
}

/** Live kitchen status from the owner's hours, re-checked every minute. Null when no hours are set. */
export function useKitchenStatus(): KitchenStatus | null {
  const s = useSettings();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);
  return kitchenStatus({ weeklyHours: s.weeklyHours, closures: s.closures, timezone: s.timezone, ordersOpen: s.ordersOpen, locale: s.locale }, now);
}

const LAMP = { open: 'bg-success animate-lamp', later: 'bg-accent', closed: 'bg-text-muted', paused: 'bg-primary' } as const;

/** The status lamp + one line, in the receipt voice. */
export function KitchenStatusLine({ className }: { className?: string }) {
  const status = useKitchenStatus();
  if (!status) return null;
  return (
    <p className={cx('label-mono flex items-center gap-2', className)}>
      <span aria-hidden="true" className={cx('h-2 w-2 shrink-0 rounded-full', LAMP[status.state])} />
      {status.text}
    </p>
  );
}
