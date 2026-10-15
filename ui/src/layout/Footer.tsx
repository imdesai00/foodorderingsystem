import { Link } from 'react-router';
import { useSettings } from '@/context/SettingsContext';
import { MailIcon, MapPinIcon, PhoneIcon } from '@/components/ui';
import { dayName, formatTime } from '@/lib/format';

/** Groups consecutive days that share the same hours: "Mon-Fri 9:00 AM - 5:00 PM". */
export function groupHours(hours: { day: number; open: string; close: string; closed: boolean }[], locale?: string): { days: string; text: string }[] {
  const ordered = [1, 2, 3, 4, 5, 6, 0].map((d) => hours.find((h) => h.day === d)).filter((h): h is NonNullable<typeof h> => !!h);
  const sig = (h: (typeof ordered)[number]) => (h.closed ? 'closed' : `${h.open}-${h.close}`);
  const groups: (typeof ordered)[] = [];
  for (const h of ordered) {
    const last = groups[groups.length - 1];
    if (last && sig(last[0]!) === sig(h)) last.push(h); else groups.push([h]);
  }
  return groups.map((g) => ({
    days: g.length === 1 ? dayName(g[0]!.day, locale, 'short') : `${dayName(g[0]!.day, locale, 'short')} – ${dayName(g[g.length - 1]!.day, locale, 'short')}`,
    text: g[0]!.closed ? 'Closed' : `${formatTime(g[0]!.open, locale)} – ${formatTime(g[0]!.close, locale)}`,
  }));
}

/** Everything here comes from Settings; each block hides itself when its data is empty. */
export function Footer() {
  const s = useSettings();
  const hours = groupHours(s.weeklyHours, s.locale);
  const anyOpen = s.weeklyHours.some((h) => !h.closed);
  const hasContact = !!(s.phone || s.email || s.address);
  return (
    <footer className="mt-auto border-t border-border bg-surface">
      <div className="container-page grid gap-10 py-12 md:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-3 lg:col-span-1">
          <p className="font-display text-2xl font-semibold">{s.businessName}</p>
          {s.seo.defaultDescription && <p className="max-w-xs text-text-muted">{s.seo.defaultDescription}</p>}
        </div>
        {anyOpen && (
          <section aria-labelledby="footer-hours">
            <h2 id="footer-hours" className="mb-3 font-sans text-base font-semibold">Opening hours</h2>
            <dl className="space-y-1 text-sm">{hours.map((h) => <div key={h.days} className="flex justify-between gap-4"><dt className="text-text-muted">{h.days}</dt><dd>{h.text}</dd></div>)}</dl>
          </section>
        )}
        {hasContact && (
          <section aria-labelledby="footer-contact">
            <h2 id="footer-contact" className="mb-3 font-sans text-base font-semibold">Get in touch</h2>
            <ul className="space-y-2 text-sm">
              {s.phone && <li><a href={`tel:${s.phone.replace(/[^+\d]/g, '')}`} className="inline-flex min-h-touch items-center gap-2 text-text"><PhoneIcon size={16} />{s.phone}</a></li>}
              {s.email && <li><a href={`mailto:${s.email}`} className="inline-flex min-h-touch items-center gap-2 text-text"><MailIcon size={16} />{s.email}</a></li>}
              {s.address && <li className="flex items-start gap-2 py-2 text-text"><MapPinIcon size={16} className="mt-0.5 shrink-0" />{s.address}</li>}
            </ul>
          </section>
        )}
        <section aria-labelledby="footer-links">
          <h2 id="footer-links" className="mb-3 font-sans text-base font-semibold">Explore</h2>
          <ul className="space-y-1 text-sm">
            {[['/menu', 'Menu'], ['/catering', 'Catering'], ['/contact', 'Contact']].map(([to, label]) => <li key={to}><Link to={to!} className="inline-flex min-h-touch items-center text-text">{label}</Link></li>)}
            {s.socialLinks.map((l) => <li key={l.url}><a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-touch items-center text-text">{l.platform}<span className="sr-only"> (opens in a new tab)</span></a></li>)}
          </ul>
        </section>
      </div>
      <div className="border-t border-border py-4 text-center text-sm text-text-muted">© {new Date().getFullYear()} {s.businessName}</div>
    </footer>
  );
}
