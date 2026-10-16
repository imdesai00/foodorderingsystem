import { buttonClasses, ImageWithPlaceholder, KeyIcon } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import type { HomeDraft } from './homeLogic';

const cta = (primary: boolean) => buttonClasses(primary ? 'primary' : 'secondary', 'sm');

/** "How it works": tickets on a rail, like the storefront. */
function Rail({ items }: { items: HomeDraft['howItWorks'] }) {
  if (items.length === 0) return null;
  return (
    <section className="bg-surface px-5 py-8">
      <h3 className="mb-4 font-display text-3xl font-normal">How it works</h3>
      <ol className="grid gap-3 border-t-4 border-text pt-3 sm:grid-cols-2">
        {items.map((it, i) => (
          <li key={i} className="ticket ticket-edge-b scheme-paper px-4 pt-4 [--tooth:10px]">
            <p className="font-mono text-2xl font-semibold text-primary-ink">{String(i + 1).padStart(2, '0')}</p>
            <h4 className="font-semibold">{it.title || 'Untitled'}</h4><p className="text-sm text-text-muted">{it.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** "Why us": ruled columns. */
function WhyUs({ title, items }: { title: string; items: HomeDraft['whyUs'] }) {
  if (items.length === 0) return null;
  return (
    <section className="px-5 py-8">
      <h3 className="mb-4 font-display text-3xl font-normal">{title}</h3>
      <ul className="grid gap-x-5 sm:grid-cols-2">
        {items.map((it, i) => (
          <li key={i} className="space-y-2 border-t-2 border-text py-4">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border-2 border-text text-primary-ink"><KeyIcon name={it.icon} size={18} /></span>
            <h4 className="font-semibold">{it.title || 'Untitled'}</h4><p className="text-sm text-text-muted">{it.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A compact rendering of the storefront home page driven by the unsaved draft. It uses the same tokens, section order,
 * "empty means hidden" rules and fallbacks as pages/Home.tsx (featured dishes, testimonials and FAQ come from other data and
 * are not part of this editor). Inert: links and buttons here do nothing.
 */
export function HomePreview({ draft }: { draft: HomeDraft }) {
  const s = useSettings();
  const h = draft.hero;
  const has = !!h.headline;
  const empty = !has && draft.trustItems.length + draft.howItWorks.length + draft.whyUs.length === 0;
  return (
    <div className="overflow-hidden rounded-md border border-border bg-background text-text" aria-label="Live preview of the home page" role="group" {...{ inert: true }}>
      <section className="space-y-4 px-5 py-8">
        {h.eyebrow && <p className="stamp text-primary-ink">{h.eyebrow}</p>}
        <h2 className="text-balance text-5xl">{has ? h.headline : s.businessName}</h2>
        {(h.subheadline || (!has && s.seo.defaultDescription)) && <p className="text-text-muted">{h.subheadline || s.seo.defaultDescription}</p>}
        <div className="flex flex-wrap gap-2">
          <span className={cta(true)}>{h.primaryCta?.label || 'See the menu'}</span>
          {h.secondaryCta && <span className={cta(false)}>{h.secondaryCta.label}</span>}
        </div>
        {draft.heroImage && <ImageWithPlaceholder media={draft.heroImage} sizes="480px" className="pinned aspect-[4/3] w-full [--tilt:1.5deg]" />}
      </section>
      {draft.trustItems.length > 0 && (
        <ul className="scheme-invert flex flex-wrap justify-center gap-x-5 gap-y-2 px-5 py-3 font-mono text-xs font-medium uppercase tracking-[0.1em]">
          {draft.trustItems.map((t, i) => <li key={i} className="flex items-center gap-2"><KeyIcon name={t.icon} size={14} className="text-primary-ink" />{t.label}</li>)}
        </ul>
      )}
      <Rail items={draft.howItWorks} />
      <WhyUs title={`Why ${s.businessName}`} items={draft.whyUs} />
      {draft.cateringBanner.active && draft.cateringBanner.title && (
        <section className="px-5 py-8">
          <div className="space-y-3 bg-accent p-5 text-accent-foreground">
            <h3 className="font-display text-3xl font-normal text-accent-foreground">{draft.cateringBanner.title}</h3>
            {draft.cateringBanner.body && <p>{draft.cateringBanner.body}</p>}
            <span className="inline-flex min-h-touch items-center rounded bg-accent-foreground px-5 font-mono text-sm font-semibold uppercase tracking-[0.08em] text-accent">Plan your event</span>
            {draft.bannerImage && <ImageWithPlaceholder media={draft.bannerImage} sizes="480px" className="pinned aspect-[3/2] w-full [--tilt:2deg]" />}
          </div>
        </section>
      )}
      {draft.finalCta.title && (
        <section className="bg-primary px-5 py-8 text-center">
          <div className="ticket ticket-edge-y scheme-paper space-y-3 px-5">
          <h3 className="font-display text-3xl font-normal">{draft.finalCta.title}</h3>
          {draft.finalCta.body && <p className="text-text-muted">{draft.finalCta.body}</p>}
          <span className={cta(true)}>Order now</span>
          </div>
        </section>
      )}
      {empty && <p className="px-5 py-10 text-center text-text-muted">Nothing to show yet. Visitors will see a welcome message and a link to the menu.</p>}
    </div>
  );
}
