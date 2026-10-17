import { useSettings } from '@/context/SettingsContext';
import { cx } from '@/lib/format';

// Ticket-tape strip. Accent yellow for warnings (the loudest); info/success keep their AA-checked status colours.
const TONE = { info: 'bg-info text-background', success: 'bg-success text-background', warning: 'bg-accent text-accent-foreground' } as const;

/** Shows the owner's announcement when active and non-empty. Colours reuse the AA-checked status tokens. */
export function AnnouncementBanner() {
  const { announcementBanner: b } = useSettings();
  if (!b.active || !b.text.trim()) return null;
  return <div role="region" aria-label="Announcement" className={cx('px-4 py-2 text-center font-mono text-xs font-semibold uppercase tracking-[0.1em]', TONE[b.tone])}>{b.text}</div>;
}
