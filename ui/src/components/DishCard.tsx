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

/** `priority` loads the photo immediately (LCP candidates: the first row of a page). Everything else is lazy. */
export function DishCard({ item, view = 'grid', onOpen, priority }: { item: MenuItem; view?: 'grid' | 'list'; onOpen?: (slug: string) => void; priority?: boolean }) {
  const s = useSettings();
  const cart = useCart();
  const list = view === 'list';
  return (
    <Card interactive as="article" className={cx('flex overflow-hidden', list ? 'flex-row' : 'flex-col')}>
      <Link to={dishHref(item.slug)} onClick={onOpen ? (e) => { e.preventDefault(); onOpen(item.slug); } : undefined} tabIndex={-1} aria-hidden="true" className={cx('relative shrink-0', list ? 'w-32 sm:w-48' : 'w-full')}>
        <ImageWithPlaceholder media={item.images[0]} alt="" priority={priority} sizes={list ? '192px' : '(min-width: 1024px) 25vw, (min-width: 640px) 45vw, 100vw'} className={cx(list ? 'h-full min-h-32' : 'aspect-[4/3]')} fallback={<UtensilsIcon size={32} />} />
        {item.badge && <Badge tone="accent" className="absolute left-3 top-3">{item.badge}</Badge>}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
        <h3 className="text-xl leading-snug"><Link to={dishHref(item.slug)} onClick={onOpen ? (e) => { e.preventDefault(); onOpen(item.slug); } : undefined} className="text-text no-underline hover:text-primary hover:no-underline">{item.name}</Link></h3>
        {item.description && <p className={cx('text-sm text-text-muted', list ? 'line-clamp-2' : 'line-clamp-3')}>{item.description}</p>}
        {(item.tags.length > 0 || item.allergens.length > 0) && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Dietary information">
            {item.tags.map((t) => <li key={t.id}><Badge className="border-secondary/30 bg-secondary/10 text-secondary">{t.name}</Badge></li>)}
            {item.allergens.map((t) => <li key={t.id}><Badge tone="warning"><span className="sr-only">Contains </span>{t.name}</Badge></li>)}
          </ul>
        )}
        <div className="mt-auto flex items-center justify-between gap-3 pt-2">
          <Price item={item} />
          <Button size="sm" disabled={!s.ordersOpen} onClick={() => cart.addDish(item)} aria-label={`Add ${item.name} to cart`} leadingIcon={<PlusIcon size={16} />}>Add</Button>
        </div>
      </div>
    </Card>
  );
}

export function DishCardSkeleton({ view = 'grid' }: { view?: 'grid' | 'list' }) {
  return (
    <div aria-hidden="true" className={cx('flex overflow-hidden rounded-lg border border-border bg-surface-raised', view === 'list' ? 'flex-row' : 'flex-col')}>
      <div className={cx('skeleton shrink-0 rounded-none', view === 'list' ? 'h-32 w-32 sm:w-48' : 'aspect-[4/3] w-full')} />
      <div className="flex-1 space-y-3 p-4"><div className="skeleton h-6 w-2/3" /><div className="skeleton h-4 w-full" /><div className="skeleton h-4 w-1/2" /></div>
    </div>
  );
}
