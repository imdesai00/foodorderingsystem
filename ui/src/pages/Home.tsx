import { useState } from 'react';
import { Link } from 'react-router';
import { DishCard, DishCardSkeleton } from '@/components/DishCard';
import { Accordion, Badge, Button, ChevronLeftIcon, ChevronRightIcon, ErrorState, IconButton, ImageWithPlaceholder, KeyIcon, StarIcon, Skeleton, UtensilsIcon, EmptyState, Card } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { Reveal } from '@/motion/Reveal';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { cx } from '@/lib/format';
import type { Faq, HomeContent, MenuItem, Page, Testimonial } from '@/lib/types';
import { Markdown } from '@/components/Markdown';

const ctaClass = (primary: boolean) => cx('inline-flex min-h-14 items-center justify-center rounded-full px-7 text-lg font-medium no-underline hover:no-underline', primary ? 'bg-primary text-primary-foreground hover:bg-primary-hover' : 'border border-border-strong bg-surface-raised text-text hover:bg-surface');
const isExternal = (href: string) => /^https?:\/\//.test(href);
function CtaLink({ cta, primary }: { cta: { label: string; href: string }; primary: boolean }) {
  return isExternal(cta.href) ? <a href={cta.href} className={ctaClass(primary)} rel="noopener noreferrer">{cta.label}</a> : <Link to={cta.href} className={ctaClass(primary)}>{cta.label}</Link>;
}

function SectionTitle({ id, children, sub }: { id: string; children: string; sub?: string }) {
  return <div className="mb-8 max-w-2xl"><h2 id={id}>{children}</h2>{sub && <p className="mt-2 text-lg text-text-muted">{sub}</p>}</div>;
}

function Hero({ home }: { home: HomeContent }) {
  const s = useSettings();
  const h = home.hero;
  const has = !!h.headline;
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden bg-surface">
      <div className="container-page grid items-center gap-10 py-14 lg:grid-cols-2 lg:py-24">
        <Reveal className="space-y-6" stagger={0.1}>
          {h.eyebrow && <Badge tone="accent">{h.eyebrow}</Badge>}
          <h1 id="hero-title" className="text-balance font-display text-5xl">{has ? h.headline : s.businessName}</h1>
          {(h.subheadline || (!has && s.seo.defaultDescription)) && <p className="max-w-prose text-lg text-text-muted">{h.subheadline || s.seo.defaultDescription}</p>}
          <div className="flex flex-wrap gap-3">
            {h.primaryCta ? <CtaLink cta={h.primaryCta} primary /> : <Link to="/menu" className={ctaClass(true)}>See the menu</Link>}
            {h.secondaryCta && <CtaLink cta={h.secondaryCta} primary={false} />}
          </div>
        </Reveal>
        {h.image && <ImageWithPlaceholder media={h.image} priority sizes="(min-width: 1024px) 50vw, 100vw" className="aspect-[4/3] w-full rounded-lg shadow-3 lg:aspect-square" />}
      </div>
    </section>
  );
}

function Featured() {
  const s = useSettings();
  const q = useQuery((signal) => api.get<Page<MenuItem>>('/api/menu/items', { signal, query: { featured: 'true', limit: 8 } }), []);
  if (q.error && !q.data) return <section className="container-page py-12"><ErrorState message={messageFor(q.error)} onRetry={q.refetch} /></section>;
  if (!q.loading && (q.data?.items.length ?? 0) === 0) return null;
  return (
    <section aria-labelledby="featured-title" className="container-page py-16">
      <SectionTitle id="featured-title">Featured dishes</SectionTitle>
      {q.loading && !q.data
        ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <DishCardSkeleton key={i} />)}</div>
        : <Reveal className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{q.data!.items.map((d) => <DishCard key={d.id} item={d} priority={false} />)}</Reveal>}
      <div className="mt-8"><Link to="/menu" className={ctaClass(false)}>See the full menu</Link></div>
      {!s.ordersOpen && <p role="status" className="mt-4 text-sm font-medium text-warning">{s.closedMessage || 'We are not taking orders right now.'}</p>}
    </section>
  );
}

function Cards({ id, title, items, numbered }: { id: string; title: string; items: { icon: string; title: string; body: string }[]; numbered?: boolean }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={id} className={cx('py-16', numbered ? 'bg-surface' : '')}>
      <div className="container-page">
        <SectionTitle id={id}>{title}</SectionTitle>
        <Reveal as="ol" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((it, i) => (
            <li key={it.title}><Card className="h-full space-y-3 p-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary-ink">{numbered ? <span className="font-display text-xl font-semibold">{i + 1}</span> : <KeyIcon name={it.icon} size={24} />}</div>
              <h3>{it.title}</h3><p className="text-text-muted">{it.body}</p>
            </Card></li>
          ))}
        </Reveal>
      </div>
    </section>
  );
}

function Testimonials() {
  const q = useQuery((signal) => api.get<Testimonial[]>('/api/public/testimonials', { signal }), []);
  const [i, setI] = useState(0);
  const list = q.data ?? [];
  if (q.error && !q.data) return null; // a quote strip is decorative: fail quietly rather than shout
  if (!q.loading && list.length === 0) return null;
  if (q.loading && !q.data) return <section className="container-page py-16"><Skeleton className="h-40 w-full" /></section>;
  const t = list[Math.min(i, list.length - 1)]!;
  const go = (d: number) => setI((x) => (x + d + list.length) % list.length);
  return (
    <section aria-roledescription="carousel" aria-labelledby="testimonials-title" className="bg-secondary py-16 text-secondary-foreground">
      <div className="container-page">
        <h2 id="testimonials-title" className="mb-8 text-secondary-foreground">What people say</h2>
        <div className="grid items-center gap-6 md:grid-cols-[auto_1fr_auto]">
          <IconButton label="Previous testimonial" variant="ghost" onClick={() => go(-1)} className="max-md:hidden !text-secondary-foreground hover:!bg-secondary-foreground/10" disabled={list.length < 2}><ChevronLeftIcon /></IconButton>
          <figure aria-live="polite" aria-roledescription="slide" aria-label={`${i + 1} of ${list.length}`} key={t.id} className="space-y-4 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500">
            {t.rating && <p className="flex gap-1" role="img" aria-label={`${t.rating} out of 5 stars`}>{Array.from({ length: t.rating }, (_, k) => <StarIcon key={k} size={20} className="fill-current" />)}</p>}
            <blockquote className="font-display text-2xl leading-snug">“{t.quote}”</blockquote>
            <figcaption className="flex items-center gap-3">{t.avatar && <ImageWithPlaceholder media={t.avatar} alt="" sizes="48px" className="h-12 w-12 rounded-full" />}<span><span className="block font-semibold">{t.authorName}</span>{t.authorDetail && <span className="text-sm opacity-90">{t.authorDetail}</span>}</span></figcaption>
          </figure>
          <IconButton label="Next testimonial" variant="ghost" onClick={() => go(1)} className="max-md:hidden !text-secondary-foreground hover:!bg-secondary-foreground/10" disabled={list.length < 2}><ChevronRightIcon /></IconButton>
        </div>
        {list.length > 1 && <div className="mt-6 flex items-center justify-center gap-2" role="group" aria-label="Choose testimonial">{list.map((x, k) => <button key={x.id} type="button" aria-label={`Show testimonial ${k + 1}`} aria-current={k === i} onClick={() => setI(k)} className="inline-flex h-11 w-8 items-center justify-center"><span className={cx('h-2.5 rounded-full bg-secondary-foreground transition-all', k === i ? 'w-6' : 'w-2.5 opacity-50')} /></button>)}<div className="flex gap-2 md:hidden"><Button size="sm" variant="ghost" className="!text-secondary-foreground hover:!bg-secondary-foreground/10" onClick={() => go(-1)}>Previous</Button><Button size="sm" variant="ghost" className="!text-secondary-foreground hover:!bg-secondary-foreground/10" onClick={() => go(1)}>Next</Button></div></div>}
      </div>
    </section>
  );
}

function Faqs() {
  const q = useQuery((signal) => api.get<Faq[]>('/api/public/faqs', { signal }), []);
  if (q.error && !q.data) return null;
  if (!q.loading && (q.data?.length ?? 0) === 0) return null;
  return (
    <section aria-labelledby="faq-title" className="container-page py-16">
      <SectionTitle id="faq-title">Questions, answered</SectionTitle>
      {q.loading && !q.data ? <Skeleton className="h-48 w-full" /> : (
        <Accordion className="max-w-3xl" items={q.data!.map((f) => ({ id: f.id, title: f.question, content: <div className="prose max-w-none text-text-muted prose-a:text-primary"><Markdown>{f.answer}</Markdown></div> }))} />
      )}
    </section>
  );
}

export default function Home() {
  usePageMeta();
  const s = useSettings();
  const home = useQuery((signal) => api.get<HomeContent>('/api/public/home', { signal }), []);
  const h = home.data;

  if (home.error && !h) return <div className="container-page py-16"><ErrorState message={messageFor(home.error)} onRetry={home.refetch} /></div>;
  if (!h) return <div className="container-page space-y-6 py-16" aria-busy="true"><Skeleton className="h-12 w-2/3" /><Skeleton className="h-64 w-full" /></div>;

  return (
    <>
      <Hero home={h} />
      {h.trustItems.length > 0 && (
        <section aria-label="Why customers trust us" className="border-y border-border bg-background">
          <ul className="container-page flex flex-wrap justify-center gap-x-10 gap-y-3 py-5">
            {h.trustItems.map((t) => <li key={t.label} className="flex items-center gap-2 font-medium"><KeyIcon name={t.icon} size={20} className="text-primary" />{t.label}</li>)}
          </ul>
        </section>
      )}
      <Featured />
      <Cards id="how-title" title="How it works" items={h.howItWorks} numbered />
      <Cards id="why-title" title={`Why ${s.businessName}`} items={h.whyUs} />
      <Testimonials />
      {h.cateringBanner.active && h.cateringBanner.title && (
        <section aria-labelledby="catering-banner" className="container-page py-16">
          <div className="grid items-center gap-8 overflow-hidden rounded-lg bg-accent p-8 text-accent-foreground md:grid-cols-2 md:p-12">
            <div className="space-y-4"><h2 id="catering-banner" className="text-accent-foreground">{h.cateringBanner.title}</h2>{h.cateringBanner.body && <p className="text-lg">{h.cateringBanner.body}</p>}<Link to="/catering" className="inline-flex min-h-touch items-center rounded-full bg-accent-foreground px-6 font-medium text-accent no-underline hover:no-underline">Plan your event</Link></div>
            {h.cateringBanner.image && <ImageWithPlaceholder media={h.cateringBanner.image} sizes="(min-width: 768px) 50vw, 100vw" className="aspect-[3/2] w-full rounded-lg" />}
          </div>
        </section>
      )}
      <Faqs />
      {h.finalCta.title && (
        <section aria-labelledby="final-cta" className="bg-surface py-20 text-center"><div className="container-page space-y-4"><h2 id="final-cta">{h.finalCta.title}</h2>{h.finalCta.body && <p className="mx-auto max-w-prose text-lg text-text-muted">{h.finalCta.body}</p>}<Link to="/menu" className={ctaClass(true)}>Order now</Link></div></section>
      )}
      {!h.hero.headline && (h.trustItems.length + h.howItWorks.length + h.whyUs.length === 0) && (
        <section className="container-page pb-20"><EmptyState icon={<UtensilsIcon size={32} />} title="Welcome" description="We are getting everything ready. In the meantime you can browse the menu or get in touch." action={<Link to="/menu" className={ctaClass(false)}>Browse the menu</Link>} /></section>
      )}
    </>
  );
}
