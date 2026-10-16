import type { MouseEvent } from 'react';
import { Link } from 'react-router';
import { useCart } from '@/cart/CartContext';
import { Badge, Button, Card, ImageWithPlaceholder, PlusIcon, UtensilsIcon } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { cx, money } from '@/lib/format';
import type { MenuItem } from '@/lib/types';

export function Price({ item, className }: { item: Pick<MenuItem, 'priceCents' | 'compareAtPriceCents' | 'currency'>; className?: string }) {
  const s = useSettings();
  return (
    <span className={cx('inline-flex items-baseline gap-2', className)}>
      <span className="font-semibold tabular-nums">{money(item.priceCents, item.currency, s.locale)}</span>
      {item.compareAtPriceCents ? <del className="text-sm text-text-muted"><span className="sr-only">Was </span>{money(item.compareAtPriceCents, item.currency, s.locale)}</del> : null}
    </span>
  );
}

export function dishHref(slug: string): string { return `/menu?dish=${encodeURIComponent(slug)}`; }

/** Photo card for the menu's grid view. `priority` loads the photo immediately (LCP candidates: the first row). Everything else is lazy. */
export function DishCard({ item, onOpen, priority }: { item: MenuItem; onOpen?: (slug: string) => void; priority?: boolean }) {
  const s = useSettings();
  const cart = useCart();
  const open = onOpen ? (e: MouseEvent) => { e.preventDefault(); onOpen(item.slug); } : undefined;
  return (
    <Card interactive as="article" className="flex flex-col overflow-hidden">
      <Link to={dishHref(item.slug)} onClick={open} tabIndex={-1} aria-hidden="true" className="relative block w-full shrink-0">
        <ImageWithPlaceholder media={item.images[0]} alt="" priority={priority} sizes="(min-width: 1280px) 22vw, (min-width: 1024px) 30vw, (min-width: 640px) 45vw, 100vw" className="aspect-[4/3]" fallback={<UtensilsIcon size={32} />} />
        {item.badge && <span className="stamp absolute left-3 top-3 bg-surface-raised text-primary-ink">{item.badge}</span>}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
        <h3 className="font-display text-2xl font-normal leading-tight tracking-normal">
          <Link to={dishHref(item.slug)} onClick={open} className="text-text no-underline hover:underline">{item.name}</Link>
        </h3>
        {item.description && <p className="line-clamp-2 text-sm text-text-muted">{item.description}</p>}
        {(item.tags.length > 0 || item.allergens.length > 0) && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Dietary information">
            {item.tags.map((t) => <li key={t.id}><Badge tone="success">{t.name}</Badge></li>)}
            {item.allergens.map((t) => <li key={t.id}><Badge tone="warning"><span className="sr-only">Contains </span>{t.name}</Badge></li>)}
          </ul>
        )}
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-dashed border-border-strong pt-3">
          <Price item={item} className="font-mono text-lg" />
          <Button size="sm" disabled={!s.ordersOpen} onClick={() => cart.addDish(item)} aria-label={`Add ${item.name} to cart`} leadingIcon={<PlusIcon size={14} />}>Add</Button>
        </div>
      </div>
    </Card>
  );
}

/**
 * A bill-of-fare line: number, name, leader dots, price; description and dietary tags under it. The photo is shown as a small
 * thumbnail below lg; on large screens the caller can show it elsewhere (Home pins the active dish's photo beside the list).
 */
export function DishLine({ item, index, onOpen, onActive, thumb = 'always', priority }: { item: MenuItem; index: number; onOpen?: (slug: string) => void; onActive?: () => void; /** 'mobile': the caller shows photos elsewhere on large screens */ thumb?: 'always' | 'mobile'; priority?: boolean }) {
  const s = useSettings();
  const cart = useCart();
  const open = onOpen ? (e: MouseEvent) => { e.preventDefault(); onOpen(item.slug); } : undefined;
  return (
    <article onMouseEnter={onActive} onFocusCapture={onActive} className="group grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 border-b border-text/20 py-6 sm:gap-x-5">
      <span aria-hidden="true" className="label-mono pt-2.5 text-text-muted">{String(index + 1).padStart(2, '0')}</span>
      <div className="min-w-0">
        <div className="flex gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex gap-3 [align-items:last_baseline]">
              <h3 className="min-w-0 font-display text-3xl font-normal leading-tight tracking-normal">
                <Link to={dishHref(item.slug)} onClick={open} className="text-text no-underline decoration-primary hover:underline">{item.name}</Link>
              </h3>
              <span aria-hidden="true" className="leader max-sm:hidden" />
              <Price item={item} className="shrink-0 font-mono text-lg max-sm:hidden" />
            </div>
            {item.badge && <span className="stamp mt-2 text-primary-ink [--stamp-tilt:-2deg]">{item.badge}</span>}
            {item.description && <p className="mt-2 line-clamp-2 max-w-prose text-text-muted">{item.description}</p>}
          </div>
          {item.images[0] && (
            <Link to={dishHref(item.slug)} onClick={open} tabIndex={-1} aria-hidden="true" className={cx('shrink-0', thumb === 'mobile' && 'lg:hidden')}>
              <ImageWithPlaceholder media={item.images[0]} alt="" sizes="(min-width: 640px) 128px, 96px" priority={priority} className={cx('pinned h-24 w-24 sm:h-32 sm:w-32', index % 2 ? '[--tilt:-2deg]' : '[--tilt:2deg]')} />
            </Link>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Price item={item} className="font-mono text-lg sm:hidden" />
          {(item.tags.length > 0 || item.allergens.length > 0) && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Dietary information">
              {item.tags.map((t) => <li key={t.id}><Badge tone="success">{t.name}</Badge></li>)}
              {item.allergens.map((t) => <li key={t.id}><Badge tone="warning"><span className="sr-only">Contains </span>{t.name}</Badge></li>)}
            </ul>
          )}
          <Button size="sm" variant="secondary" className="ml-auto" disabled={!s.ordersOpen} onClick={() => cart.addDish(item)} aria-label={`Add ${item.name} to cart`} leadingIcon={<PlusIcon size={14} />}>Add</Button>
        </div>
      </div>
    </article>
  );
}

export function DishLineSkeleton() {
  return <div aria-hidden="true" className="space-y-3 border-b border-text/20 py-6"><div className="skeleton h-8 w-2/3" /><div className="skeleton h-4 w-full" /><div className="skeleton h-9 w-24" /></div>;
}

export function DishCardSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col overflow-hidden rounded-md border border-border bg-surface-raised">
      <div className="skeleton aspect-[4/3] w-full rounded-none" />
      <div className="flex-1 space-y-3 p-4"><div className="skeleton h-6 w-2/3" /><div className="skeleton h-4 w-full" /><div className="skeleton h-4 w-1/2" /></div>
    </div>
  );
}
