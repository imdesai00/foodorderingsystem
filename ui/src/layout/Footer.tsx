import { Link } from 'react-router';
import { useSettings } from '@/context/SettingsContext';
import { MailIcon, MapPinIcon, PhoneIcon } from '@/components/ui';
import { cx, dayName, formatTime } from '@/lib/format';
import { KitchenStatusLine } from './Brand';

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

/** Everything here comes from Settings; each block hides itself when its data is empty. The footer is the chalkboard at the end of the paper. */
export function Footer() {
  const s = useSettings();
  const hours = groupHours(s.weeklyHours, s.locale);
  const anyOpen = s.weeklyHours.some((h) => !h.closed);
  const hasContact = !!(s.phone || s.email || s.address);
  const heading = 'label-mono mb-4 text-text-muted';
  const linkCls = 'inline-flex min-h-touch items-center gap-2 text-text no-underline hover:underline';
  return (
    <footer className="scheme-invert mt-auto overflow-hidden">
      <div className="container-page grid gap-x-10 gap-y-12 pb-10 pt-16 md:grid-cols-2 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-4">
          <KitchenStatusLine />
          {s.seo.defaultDescription && <p className="max-w-sm text-lg text-text-muted">{s.seo.defaultDescription}</p>}
        </div>
        {anyOpen && (
          <section aria-labelledby="footer-hours" className="lg:col-span-4">
            <h2 id="footer-hours" className={heading}>Opening hours</h2>
            <dl className="space-y-2 font-mono text-sm">
              {hours.map((h) => <div key={h.days} className="flex gap-2"><dt>{h.days}</dt><span aria-hidden="true" className="leader" /><dd className="tabular">{h.text}</dd></div>)}
            </dl>
          </section>
        )}
        {hasContact && (
          <section aria-labelledby="footer-contact" className="lg:col-span-2">
            <h2 id="footer-contact" className={heading}>Get in touch</h2>
            <ul className="space-y-1 text-sm">
              {s.phone && <li><a href={`tel:${s.phone.replace(/[^+\d]/g, '')}`} className={linkCls}><PhoneIcon size={16} />{s.phone}</a></li>}
              {s.email && <li><a href={`mailto:${s.email}`} className={cx(linkCls, 'break-all')}><MailIcon size={16} className="shrink-0" />{s.email}</a></li>}
              {s.address && <li className="flex items-start gap-2 py-2 text-text"><MapPinIcon size={16} className="mt-0.5 shrink-0" />{s.address}</li>}
            </ul>
          </section>
        )}
        <section aria-labelledby="footer-links" className="lg:col-span-2">
          <h2 id="footer-links" className={heading}>Explore</h2>
          <ul className="space-y-1 font-mono text-sm uppercase tracking-[0.08em]">
            {[['/menu', 'Menu'], ['/catering', 'Catering'], ['/contact', 'Contact']].map(([to, label]) => <li key={to}><Link to={to!} className={linkCls}>{label}</Link></li>)}
            {s.socialLinks.map((l) => <li key={l.url}><a href={l.url} target="_blank" rel="noopener noreferrer" className={linkCls}>{l.platform}<span className="sr-only"> (opens in a new tab)</span></a></li>)}
          </ul>
        </section>
      </div>
      {/* The name set as large as the page allows, sized to its own length with container units so it never overflows */}
      <div className="container-page [container-type:inline-size]">
        <p aria-hidden="true" className="-mb-[0.18em] select-none whitespace-nowrap font-display leading-none text-text"
          style={{ fontSize: `min(16rem, calc(100cqw / ${Math.max(4, s.businessName.length * 0.43).toFixed(2)}))` }}>{s.businessName}</p>
      </div>
      <div className="border-t border-border">
        <div className="container-page flex flex-wrap items-center justify-between gap-2 py-4 font-mono text-xs uppercase tracking-[0.1em] text-text-muted">
          <span>© {new Date().getFullYear()} {s.businessName}</span>
        </div>
      </div>
    </footer>
  );
}
