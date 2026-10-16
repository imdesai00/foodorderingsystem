import { useState } from 'react';
import { Link } from 'react-router';
import { DishLine, DishLineSkeleton } from '@/components/DishCard';
import { Accordion, buttonClasses, ErrorState, ImageWithPlaceholder, KeyIcon, Skeleton, UtensilsIcon, EmptyState } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { KitchenStatusLine } from '@/layout/Brand';
import { Reveal } from '@/motion/Reveal';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { cx } from '@/lib/format';
import type { Faq, HomeContent, MenuItem, Page, Testimonial } from '@/lib/types';
import { Markdown } from '@/components/Markdown';

/*
 * Home, "Kitchen Ticket". Every section has its own layout on purpose:
 *   masthead (oversized type + pinned photo) / ticker tape / bill of fare with a pinned photo that follows the hovered dish /
 *   tickets on a rail / ruled editorial columns / chalkboard quote / yellow order slip / two-column questions / a ticket on tomato.
 * All copy and images come from the owner's content; each section hides itself when its data is empty.
 */

const cta = (primary: boolean) => cx(buttonClasses(primary ? 'primary' : 'secondary', 'lg'), 'no-underline hover:no-underline');
const isExternal = (href: string) => /^https?:\/\//.test(href);
function CtaLink({ link, primary }: { link: { label: string; href: string }; primary: boolean }) {
  return isExternal(link.href) ? <a href={link.href} className={cta(primary)} rel="noopener noreferrer">{link.label}</a> : <Link to={link.href} className={cta(primary)}>{link.label}</Link>;
}

/** Section kicker: a mono number and label over a rule, like the headings on a printed docket. */
function Kicker({ n, children, className }: { n: string; children: string; className?: string }) {
  return <p aria-hidden="true" className={cx('label-mono mb-4 flex items-center gap-3 text-text-muted', className)}><span>{n}</span><span className="h-px w-10 bg-current" />{children}</p>;
}

function Hero({ home }: { home: HomeContent }) {
  const s = useSettings();
  const h = home.hero;
  const has = !!h.headline;
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden">
      <div className="container-page grid grid-cols-1 gap-x-8 gap-y-8 pb-14 pt-10 lg:grid-cols-12 lg:pb-24 lg:pt-16">
        <div className="relative z-raised lg:col-span-8 lg:col-start-1 lg:row-start-1">
          <KitchenStatusLine className="mb-6 text-text-muted" />
          {h.eyebrow && <p className="stamp mb-6 text-primary-ink motion-safe:animate-stamp-in">{h.eyebrow}</p>}
          <h1 id="hero-title" className="text-balance text-7xl">{has ? h.headline : s.businessName}</h1>
        </div>
        {h.image && (
          // The photo is pinned over the grid, overlapping the headline's column on large screens
          <div className="relative lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1 lg:mt-10">
            <ImageWithPlaceholder media={h.image} priority sizes="(min-width: 1024px) 40vw, 100vw" className="pinned aspect-[4/5] w-full [--tilt:2deg] max-lg:aspect-[4/3]" />
          </div>
        )}
        <div className="space-y-8 lg:col-span-6 lg:col-start-1 lg:row-start-2">
          {(h.subheadline || (!has && s.seo.defaultDescription)) && <p className="max-w-xl text-xl text-text-muted">{h.subheadline || s.seo.defaultDescription}</p>}
          <div className="flex flex-wrap gap-3">
            {h.primaryCta ? <CtaLink link={h.primaryCta} primary /> : <Link to="/menu" className={cta(true)}>See the menu</Link>}
            {h.secondaryCta && <CtaLink link={h.secondaryCta} primary={false} />}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Trust items as ticker tape: one chalkboard strip, mono capitals, separated by asterisks. Static (no marquee: moving text needs a pause control). */
function TickerTape({ items }: { items: HomeContent['trustItems'] }) {
  if (items.length === 0) return null;
  return (
    <section aria-label="Why customers trust us" className="scheme-invert">
      <ul className="container-page flex flex-wrap items-center gap-x-6 gap-y-2 py-4 max-sm:flex-col max-sm:items-start sm:justify-center font-mono text-xs font-medium uppercase tracking-[0.12em] sm:text-sm">
        {items.map((t, i) => (
          <li key={t.label} className="flex items-center gap-6">
            {i > 0 && <span aria-hidden="true" className="text-primary-ink max-sm:hidden">✳</span>}
            <span className="flex items-center gap-2"><KeyIcon name={t.icon} size={16} className="text-primary-ink" />{t.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Featured dishes as a bill of fare. On large screens the photo of the dish you hover or focus is pinned beside the list. */
function Featured() {
  const s = useSettings();
  const q = useQuery((signal) => api.get<Page<MenuItem>>('/api/menu/items', { signal, query: { featured: 'true', limit: 8 } }), []);
  const [active, setActive] = useState(0);
  if (q.error && !q.data) return <section className="container-page py-12"><ErrorState message={messageFor(q.error)} onRetry={q.refetch} /></section>;
  if (!q.loading && (q.data?.items.length ?? 0) === 0) return null;
  const items = q.data?.items ?? [];
  const withPhoto = items.filter((d) => d.images[0]);
  return (
    <section aria-labelledby="featured-title" className="container-page py-16 lg:py-24">
      <div className="grid gap-x-16 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <Kicker n="01">Bill of fare</Kicker>
          <h2 id="featured-title" className="mb-6 text-6xl">Featured dishes</h2>
          {q.loading && !q.data
            ? Array.from({ length: 4 }, (_, i) => <DishLineSkeleton key={i} />)
            : <div className="border-t-2 border-text">{items.map((d, i) => <DishLine key={d.id} item={d} index={i} thumb="mobile" onActive={() => setActive(i)} />)}</div>}
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Link to="/menu" className={cta(true)}>See the full menu</Link>
            {!s.ordersOpen && <p role="status" className="font-medium text-warning-ink">{s.closedMessage || 'We are not taking orders right now.'}</p>}
          </div>
        </div>
        {withPhoto.length > 0 && (
          <div aria-hidden="true" className="hidden lg:col-span-5 lg:block">
            <div className="sticky top-28 mt-24">
              {/* Every photo is stacked in place; only opacity changes, so swapping never moves anything */}
              <div className="pinned relative aspect-[4/5] [--tilt:-2deg]">
                {items.map((d, i) => d.images[0] && (
                  <ImageWithPlaceholder key={d.id} media={d.images[0]} alt="" sizes="36vw"
                    className={cx('!absolute inset-0 transition-opacity duration-slow ease-out', i === active ? 'opacity-100' : 'opacity-0')} />
                ))}
              </div>
              <p className="label-mono mt-5 text-right text-text-muted">No. {String(active + 1).padStart(2, '0')} · {items[active]?.name}</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/** How it works: paper tickets clipped to a rail, alternately tilted. A vertical rail on phones. */
function TicketRail({ items }: { items: HomeContent['howItWorks'] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="how-title" className="overflow-hidden bg-surface py-16 lg:py-24">
      <div className="container-page">
        <Kicker n="02">On the rail</Kicker>
        <h2 id="how-title" className="mb-12 text-6xl">How it works</h2>
        <div className="relative">
          {/* the rail */}
          <div aria-hidden="true" className="absolute left-3 top-0 h-full w-1.5 rounded-full bg-text/80 md:left-0 md:h-1.5 md:w-full" />
          <Reveal as="ol" className="relative grid gap-8 pl-10 md:grid-cols-3 md:gap-6 md:pl-0 md:pt-0">
            {items.map((it, i) => (
              <li key={it.title} className="relative md:pt-6" style={{ ['--tilt' as string]: `${i % 2 ? 1.5 : -1.5}deg` }}>
                {/* the clip holding the ticket */}
                <span aria-hidden="true" className="absolute -left-[1.85rem] top-6 h-1.5 w-5 rounded-sm bg-text md:left-1/2 md:top-0 md:h-8 md:w-3 md:-translate-x-1/2" />
                <div className="ticket ticket-edge-b scheme-paper px-6 pt-6 transition-transform duration-base ease-snap md:[transform:rotate(var(--tilt))] md:hover:[transform:rotate(0deg)]">
                  <p aria-hidden="true" className="font-mono text-5xl font-semibold text-primary-ink">{String(i + 1).padStart(2, '0')}</p>
                  <h3 className="mt-3 text-xl">{it.title}</h3>
                  <p className="mt-2 text-text-muted">{it.body}</p>
                </div>
              </li>
            ))}
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/** Why us: ruled editorial columns under a heading that sticks on large screens. */
function WhyUs({ items }: { items: HomeContent['whyUs'] }) {
  const s = useSettings();
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="why-title" className="container-page py-16 lg:py-28">
      <div className="grid gap-10 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <div className="lg:sticky lg:top-28">
            <Kicker n="03">The house</Kicker>
            <h2 id="why-title" className="text-6xl">Why {s.businessName}</h2>
          </div>
        </div>
        <Reveal as="ul" className="grid gap-x-10 sm:grid-cols-2 lg:col-span-8">
          {items.map((it) => (
            <li key={it.title} className="border-t-2 border-text py-8">
              <span className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-full border-2 border-text text-primary-ink"><KeyIcon name={it.icon} size={22} /></span>
              <h3 className="text-2xl">{it.title}</h3>
              <p className="mt-3 text-lg text-text-muted">{it.body}</p>
            </li>
          ))}
        </Reveal>
      </div>
    </section>
  );
}

/** One quote at a time, set huge on the chalkboard. */
function Testimonials() {
  const q = useQuery((signal) => api.get<Testimonial[]>('/api/public/testimonials', { signal }), []);
  const [i, setI] = useState(0);
  const list = q.data ?? [];
  if (q.error && !q.data) return null; // a quote strip is decorative: fail quietly rather than shout
  if (!q.loading && list.length === 0) return null;
  if (q.loading && !q.data) return <section className="scheme-invert py-20"><div className="container-page"><Skeleton className="h-48 w-full" /></div></section>;
  const t = list[Math.min(i, list.length - 1)]!;
  const go = (d: number) => setI((x) => (x + d + list.length) % list.length);
  const ctl = 'inline-flex min-h-touch items-center px-2 font-mono text-sm font-semibold uppercase tracking-[0.1em] text-text hover:underline disabled:opacity-40';
  return (
    <section aria-roledescription="carousel" aria-labelledby="testimonials-title" className="scheme-invert relative overflow-hidden py-20 lg:py-28">
      <svg aria-hidden="true" viewBox="0 0 120 100" className="pointer-events-none mb-8 ml-4 w-16 fill-primary sm:ml-6 lg:absolute lg:left-10 lg:top-36 lg:mb-0 lg:ml-0 lg:w-44">
        <path d="M0 100V58C0 24 18 4 50 0v18C32 24 26 36 26 52h24v48Zm70 0V58c0-34 18-54 50-58v18c-18 6-24 18-24 34h24v48Z" />
      </svg>
      <div className="container-page relative">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <h2 id="testimonials-title" className="label-mono font-sans text-text-muted">What people say</h2>
          {list.length > 1 && (
            <div className="flex items-center gap-2" role="group" aria-label="Choose testimonial">
              <button type="button" className={ctl} onClick={() => go(-1)}>Prev</button>
              <span className="font-mono text-sm tabular-nums text-text-muted" aria-hidden="true">{String(i + 1).padStart(2, '0')} / {String(list.length).padStart(2, '0')}</span>
              <button type="button" className={ctl} onClick={() => go(1)}>Next</button>
            </div>
          )}
        </div>
        <figure aria-live="polite" aria-roledescription="slide" aria-label={`${i + 1} of ${list.length}`} key={t.id} className="max-w-5xl motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500 lg:ml-[16%]">
          <blockquote className="text-balance font-display text-4xl leading-[1.1] sm:text-5xl">{t.quote}</blockquote>
          <figcaption className="mt-10 flex items-center gap-4">
            {t.avatar && <ImageWithPlaceholder media={t.avatar} alt="" sizes="56px" className="h-14 w-14 rounded-full" />}
            <span>
              <span className="block font-mono text-sm font-semibold uppercase tracking-[0.1em]">{t.authorName}</span>
              {t.authorDetail && <span className="text-sm text-text-muted">{t.authorDetail}</span>}
              {t.rating && <span className="mt-1 block font-mono text-sm text-primary-ink" role="img" aria-label={`${t.rating} out of 5 stars`}>{'★'.repeat(t.rating)}</span>}
            </span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

/** The catering slip: a yellow order slip with the photo pinned so it breaks out of the slip's top edge. */
function CateringSlip({ banner }: { banner: HomeContent['cateringBanner'] }) {
  if (!banner.active || !banner.title) return null;
  return (
    <section aria-labelledby="catering-banner" className="container-page py-16 lg:py-28">
      <div className="relative grid items-end gap-8 bg-accent px-6 pb-10 pt-10 text-accent-foreground sm:px-10 lg:grid-cols-12 lg:px-14 lg:pb-14">
        <div className="space-y-5 lg:col-span-7">
          <p className="label-mono">Catering</p>
          <h2 id="catering-banner" className="text-6xl text-accent-foreground">{banner.title}</h2>
          {banner.body && <p className="max-w-xl text-lg">{banner.body}</p>}
          <Link to="/catering" className="inline-flex min-h-14 items-center rounded bg-accent-foreground px-7 font-mono text-base font-semibold uppercase tracking-[0.08em] text-accent no-underline transition-transform duration-fast ease-snap hover:-translate-y-0.5 hover:no-underline">Plan your event</Link>
        </div>
        {banner.image && (
          <div className="lg:col-span-5 lg:-mt-32">
            <ImageWithPlaceholder media={banner.image} sizes="(min-width: 1024px) 36vw, 100vw" className="pinned aspect-[4/3] w-full [--tilt:3deg] lg:aspect-[4/5]" />
          </div>
        )}
      </div>
    </section>
  );
}

function Faqs() {
  const q = useQuery((signal) => api.get<Faq[]>('/api/public/faqs', { signal }), []);
  if (q.error && !q.data) return null;
  if (!q.loading && (q.data?.length ?? 0) === 0) return null;
  return (
    <section aria-labelledby="faq-title" className="container-page py-16 lg:py-24">
      <div className="grid gap-10 lg:grid-cols-12">
        <div className="lg:col-span-4"><Kicker n="04">Before you order</Kicker><h2 id="faq-title" className="text-6xl">Questions, answered</h2></div>
        <div className="lg:col-span-8">
          {q.loading && !q.data ? <Skeleton className="h-48 w-full" /> : (
            <Accordion items={q.data!.map((f) => ({ id: f.id, title: f.question, content: <div className="prose max-w-none text-text-muted"><Markdown>{f.answer}</Markdown></div> }))} />
          )}
        </div>
      </div>
    </section>
  );
}

/** The last word: a paper ticket on a tomato band, with the live kitchen status. */
function FinalTicket({ final }: { final: HomeContent['finalCta'] }) {
  if (!final.title) return null;
  return (
    <section aria-labelledby="final-cta" className="bg-primary px-4 py-16 sm:py-24">
      <div className="mx-auto max-w-2xl [filter:drop-shadow(0_18px_30px_rgb(0_0_0/0.25))]">
        <div className="ticket ticket-edge-y scheme-paper px-6 text-center sm:px-12">
          <KitchenStatusLine className="justify-center text-text-muted" />
          <hr className="perforation my-6" />
          <h2 id="final-cta" className="text-balance text-6xl">{final.title}</h2>
          {final.body && <p className="mx-auto mt-5 max-w-prose text-lg text-text-muted">{final.body}</p>}
          <Link to="/menu" className={cx(cta(true), 'mt-8')}>Order now</Link>
          <hr className="perforation mt-8" />
        </div>
      </div>
    </section>
  );
}

export default function Home() {
  usePageMeta();
  const home = useQuery((signal) => api.get<HomeContent>('/api/public/home', { signal }), []);
  const h = home.data;

  if (home.error && !h) return <div className="container-page py-16"><ErrorState message={messageFor(home.error)} onRetry={home.refetch} /></div>;
  if (!h) return <div className="container-page space-y-6 py-16" aria-busy="true"><Skeleton className="h-24 w-3/4" /><Skeleton className="h-72 w-full" /></div>;

  return (
    <>
      <Hero home={h} />
      <TickerTape items={h.trustItems} />
      <Featured />
      <TicketRail items={h.howItWorks} />
      <WhyUs items={h.whyUs} />
      <Testimonials />
      <CateringSlip banner={h.cateringBanner} />
      <Faqs />
      <FinalTicket final={h.finalCta} />
      {!h.hero.headline && (h.trustItems.length + h.howItWorks.length + h.whyUs.length === 0) && (
        <section className="container-page pb-20"><EmptyState icon={<UtensilsIcon size={32} />} title="Welcome" description="We are getting everything ready. In the meantime you can browse the menu or get in touch." action={<Link to="/menu" className={cta(false)}>Browse the menu</Link>} /></section>
      )}
    </>
  );
}
