import { Badge, Card, ImageWithPlaceholder, KeyIcon } from '@/components/ui';
import { cx } from '@/lib/format';
import { useSettings } from '@/context/SettingsContext';
import type { HomeDraft } from './homeLogic';

const cta = (primary: boolean) => cx('inline-flex min-h-touch items-center justify-center rounded-full px-5 text-base font-medium', primary ? 'bg-primary text-primary-foreground' : 'border border-border-strong bg-surface-raised text-text');

function Cards({ title, items, numbered }: { title: string; items: { icon: string; title: string; body: string }[]; numbered?: boolean }) {
  if (items.length === 0) return null;
  return (
    <section className={cx('px-5 py-8', numbered && 'bg-surface')}>
      <h3 className="mb-4 font-display text-2xl">{title}</h3>
      <ol className="grid gap-3 sm:grid-cols-2">
        {items.map((it, i) => (
          <li key={i}><Card className="h-full space-y-2 p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary-ink">{numbered ? <span className="font-display text-lg font-semibold">{i + 1}</span> : <KeyIcon name={it.icon} size={20} />}</div>
            <h4 className="font-semibold">{it.title || 'Untitled'}</h4><p className="text-sm text-text-muted">{it.body}</p>
          </Card></li>
        ))}
      </ol>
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
    <div className="overflow-hidden rounded-lg border border-border bg-background text-text" aria-label="Live preview of the home page" role="group" {...{ inert: true }}>
      <section className="space-y-4 bg-surface px-5 py-8">
        {h.eyebrow && <Badge tone="accent">{h.eyebrow}</Badge>}
        <h2 className="text-balance font-display text-3xl">{has ? h.headline : s.businessName}</h2>
        {(h.subheadline || (!has && s.seo.defaultDescription)) && <p className="text-text-muted">{h.subheadline || s.seo.defaultDescription}</p>}
        <div className="flex flex-wrap gap-2">
          <span className={cta(true)}>{h.primaryCta?.label || 'See the menu'}</span>
          {h.secondaryCta && <span className={cta(false)}>{h.secondaryCta.label}</span>}
        </div>
        {draft.heroImage && <ImageWithPlaceholder media={draft.heroImage} sizes="480px" className="aspect-[4/3] w-full rounded-lg shadow-3" />}
      </section>
      {draft.trustItems.length > 0 && (
        <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2 border-y border-border px-5 py-4">
          {draft.trustItems.map((t, i) => <li key={i} className="flex items-center gap-2 text-sm font-medium"><KeyIcon name={t.icon} size={18} className="text-primary" />{t.label}</li>)}
        </ul>
      )}
      <Cards title="How it works" items={draft.howItWorks} numbered />
      <Cards title={`Why ${s.businessName}`} items={draft.whyUs} />
      {draft.cateringBanner.active && draft.cateringBanner.title && (
        <section className="px-5 py-8">
          <div className="space-y-3 rounded-lg bg-accent p-5 text-accent-foreground">
            <h3 className="font-display text-2xl text-accent-foreground">{draft.cateringBanner.title}</h3>
            {draft.cateringBanner.body && <p>{draft.cateringBanner.body}</p>}
            <span className="inline-flex min-h-touch items-center rounded-full bg-accent-foreground px-5 font-medium text-accent">Plan your event</span>
            {draft.bannerImage && <ImageWithPlaceholder media={draft.bannerImage} sizes="480px" className="aspect-[3/2] w-full rounded-lg" />}
          </div>
        </section>
      )}
      {draft.finalCta.title && (
        <section className="space-y-3 bg-surface px-5 py-10 text-center">
          <h3 className="font-display text-2xl">{draft.finalCta.title}</h3>
          {draft.finalCta.body && <p className="text-text-muted">{draft.finalCta.body}</p>}
          <span className={cta(true)}>Order now</span>
        </section>
      )}
      {empty && <p className="px-5 py-10 text-center text-text-muted">Nothing to show yet. Visitors will see a welcome message and a link to the menu.</p>}
    </div>
  );
}
