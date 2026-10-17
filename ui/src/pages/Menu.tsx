import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useCart } from '@/cart/CartContext';
import { DishCard, DishCardSkeleton, DishLine, DishLineSkeleton, Price } from '@/components/DishCard';
import { KitchenStatusLine } from '@/layout/Brand';
import { Badge, Button, EmptyState, ErrorState, FormField, GridIcon, IconButton, ImageWithPlaceholder, Input, ListIcon, Modal, Pagination, QuantityStepper, SearchIcon, Select, Skeleton, UtensilsIcon } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { cx } from '@/lib/format';
import type { Category, MenuItem, Page, Tag } from '@/lib/types';

const PAGE_SIZE = 12;
const SORTS = [{ value: '', label: 'Menu order' }, { value: 'popular', label: 'Most popular' }, { value: 'price_asc', label: 'Price: low to high' }, { value: 'price_desc', label: 'Price: high to low' }, { value: 'newest', label: 'Newest' }];

/** A filter as a ticket checkbox: [x] LABEL in mono capitals; pressed = inked in. */
function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={cx('inline-flex min-h-touch shrink-0 items-center gap-2 rounded-sm border-2 px-3 font-mono text-xs font-semibold uppercase tracking-[0.08em] transition-colors duration-fast', active ? 'border-text bg-text text-background' : 'border-border-strong text-text hover:border-text')}>
      <span aria-hidden="true" className={cx('inline-flex h-3.5 w-3.5 items-center justify-center border-[1.5px] border-current text-[0.6rem] leading-none')}>{active ? '✕' : ''}</span>{children}
    </button>
  );
}

/** A category as a numbered tab with the tomato rule under the current one (same voice as the main navigation). */
function CategoryTab({ active, onClick, n, children }: { active: boolean; onClick: () => void; n: number; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={cx('relative inline-flex min-h-touch shrink-0 items-center gap-1.5 px-3 font-mono text-[0.8125rem] font-medium uppercase tracking-[0.1em] text-text',
        'after:absolute after:inset-x-3 after:bottom-1 after:h-0.5 after:origin-left after:bg-primary after:transition-transform after:duration-base after:ease-snap', active ? 'after:scale-x-100' : 'after:scale-x-0 hover:after:scale-x-100')}>
      <span aria-hidden="true" className="text-text-muted">{String(n).padStart(2, '0')}</span>{children}
    </button>
  );
}

const printedDate = (locale: string) => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

function DishDialog({ slug, onClose }: { slug: string; onClose: () => void }) {
  const s = useSettings();
  const cart = useCart();
  const [qty, setQty] = useState(1);
  const [active, setActive] = useState(0);
  const dish = useQuery((signal) => api.get<MenuItem>(`/api/menu/items/${encodeURIComponent(slug)}`, { signal }), [slug]);
  const d = dish.data;
  usePageMeta(d ? { title: d.name, description: d.description, image: d.images[0]?.url } : {});
  return (
    <Modal open onClose={onClose} title={d?.name ?? 'Dish details'} hideTitle={!d} size="lg"
      footer={d ? <div className="flex flex-wrap items-center justify-between gap-3"><Price item={d} className="font-mono text-2xl" /><div className="flex flex-wrap items-center gap-3"><QuantityStepper label={`${d.name} quantity`} value={qty} onChange={setQty} /><Button disabled={!s.ordersOpen} onClick={() => { cart.addDish(d, qty); onClose(); }}>Add to cart</Button></div></div> : undefined}>
      {dish.loading && !d ? <div className="space-y-4" aria-busy="true"><div className="skeleton aspect-[4/3] w-full" /><div className="skeleton h-5 w-2/3" /><div className="skeleton h-5 w-full" /></div>
        : dish.error && !d ? <ErrorState message={messageFor(dish.error)} onRetry={dish.refetch} />
        : d ? (
          <div className="grid gap-6 md:grid-cols-2">
            {d.images.length > 0 && (
              <div className="space-y-3">
                <ImageWithPlaceholder media={d.images[active]} sizes="(min-width: 768px) 380px, 100vw" priority className="pinned aspect-[4/5] w-full [--tilt:-1deg] max-md:aspect-[4/3]" />
                {d.images.length > 1 && <ul className="flex gap-2" aria-label="More photos">{d.images.map((m, i) => <li key={m.id}><button type="button" aria-label={`Show photo ${i + 1}`} aria-pressed={i === active} onClick={() => setActive(i)} className={cx('overflow-hidden rounded-sm border-2', i === active ? 'border-text' : 'border-transparent')}><ImageWithPlaceholder media={m} alt="" sizes="64px" className="h-14 w-14" /></button></li>)}</ul>}
              </div>
            )}
            <div className="space-y-5">
            {d.badge && <p className="stamp text-primary-ink">{d.badge}</p>}
            {d.description && <p className="text-lg">{d.description}</p>}
            {(d.servesMin || d.servesMax) && <p className="label-mono text-text-muted">Serves {d.servesMin === d.servesMax || !d.servesMax ? d.servesMin : `${d.servesMin}–${d.servesMax}`}</p>}
            {d.tags.length > 0 && <div><h3 className="label-mono mb-2 text-text-muted">Dietary</h3><ul className="flex flex-wrap gap-2">{d.tags.map((t) => <li key={t.id}><Badge tone="success">{t.name}</Badge></li>)}</ul></div>}
            {d.allergens.length > 0 && <div><h3 className="label-mono mb-2 text-text-muted">Allergens</h3><ul className="flex flex-wrap gap-2">{d.allergens.map((t) => <li key={t.id}><Badge tone="warning">{t.name}</Badge></li>)}</ul></div>}
            {d.ingredients.length > 0 && <div><h3 className="label-mono mb-2 text-text-muted">Ingredients</h3><p className="text-text-muted">{d.ingredients.join(', ')}</p></div>}
            </div>
            {!s.ordersOpen && <p role="status" className="rounded-sm bg-warning/10 p-3 text-sm font-medium text-warning-ink md:col-span-2">{s.closedMessage || 'We are not taking orders right now.'}</p>}
          </div>
        ) : null}
    </Modal>
  );
}

export default function Menu() {
  usePageMeta({ title: 'Menu', description: undefined });
  const s = useSettings();
  const [params, setParams] = useSearchParams();
  const category = params.get('category') ?? '';
  const tag = params.get('tag') ?? '';
  const sort = params.get('sort') ?? '';
  // The bill of fare (list) is the default; "grid" shows photo cards.
  const view = params.get('view') === 'grid' ? 'grid' : 'list';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const dish = params.get('dish') ?? '';
  const q = params.get('q') ?? '';

  const update = (patch: Record<string, string | null>, resetPage = true) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    if (resetPage) next.delete('page');
    return next;
  }, { replace: true });

  const [search, setSearch] = useState(q);
  const [seenQ, setSeenQ] = useState(q);
  if (q !== seenQ) { setSeenQ(q); setSearch(q); } // the URL changed elsewhere (e.g. "Clear filters"): follow it
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(searchTimer.current), []);
  const onSearch = (value: string) => {
    setSearch(value);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => update({ q: value.trim() || null }), 300);
  };

  const categories = useQuery((signal) => api.get<Category[]>('/api/menu/categories', { signal }), []);
  const tags = useQuery((signal) => api.get<Tag[]>('/api/menu/tags', { signal }), []);
  const items = useQuery((signal) => api.get<Page<MenuItem>>('/api/menu/items', { signal, query: { category, tag, q, sort, page, limit: PAGE_SIZE } }), [category, tag, q, sort, page]);
  const dietary = useMemo(() => (tags.data ?? []).filter((t) => t.kind === 'dietary'), [tags.data]);

  const filtered = !!(category || tag || q);
  const total = items.data?.total ?? 0;

  return (
    <div>
      {/* Masthead: the printed header of a bill of fare. Today's date and the live kitchen status, then the title set huge. */}
      <div className="container-page pb-8 pt-10 lg:pt-14">
        <div className="label-mono flex flex-wrap items-center justify-between gap-3 border-b-2 border-text pb-3 text-text-muted">
          <span>Bill of fare · {printedDate(s.locale)}</span>
          <KitchenStatusLine />
        </div>
        <h1 className="mt-6 text-mega">Our menu</h1>
        {!s.ordersOpen && <p role="status" className="stamp mt-6 text-primary-ink [--stamp-tilt:-1.5deg]">{s.closedMessage || 'We are not taking orders right now. You can still browse the menu.'}</p>}
      </div>

      {/* While the categories load the bar keeps its height with placeholder chips, so the page below does not jump when they arrive. */}
      {categories.loading && !categories.data ? (
        <div className="sticky top-16 z-sticky border-y border-text bg-background lg:top-[4.5rem]" aria-hidden="true">
          <div className="container-page flex gap-2 py-1">{['w-16', 'w-24', 'w-20', 'w-28'].map((w) => <Skeleton key={w} className={`h-11 ${w}`} />)}</div>
        </div>
      ) : (categories.data?.length ?? 0) > 0 && (
        <div className="sticky top-16 z-sticky border-y border-text bg-background lg:top-[4.5rem]">
          <nav aria-label="Menu categories" className="container-page relative flex overflow-x-auto py-1">
            <CategoryTab n={0} active={!category} onClick={() => update({ category: null })}>All</CategoryTab>
            {categories.data!.map((c, i) => <CategoryTab key={c.id} n={i + 1} active={category === c.slug} onClick={() => update({ category: c.slug })}>{c.name}</CategoryTab>)}
          </nav>
        </div>
      )}

      <div className="container-page space-y-6 py-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end">
          <FormField label="Search the menu" className="flex-1" hideLabel>{(p) => (
            <div className="relative"><SearchIcon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" /><Input {...p} type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Search dishes" className="pl-10" /></div>
          )}</FormField>
          <FormField label="Sort by" className="md:w-56">{(p) => <Select {...p} value={sort} onChange={(e) => update({ sort: e.target.value || null })} options={SORTS} />}</FormField>
          <div className="flex gap-1" role="group" aria-label="Layout">
            <IconButton label="List view" variant="secondary" aria-pressed={view === 'list'} onClick={() => update({ view: null }, false)} className={view === 'list' ? '!bg-text !text-background' : 'border-border-strong'}><ListIcon /></IconButton>
            <IconButton label="Grid view" variant="secondary" aria-pressed={view === 'grid'} onClick={() => update({ view: 'grid' }, false)} className={view === 'grid' ? '!bg-text !text-background' : 'border-border-strong'}><GridIcon /></IconButton>
          </div>
        </div>

        {tags.loading && !tags.data && <div className="flex items-center gap-2" aria-hidden="true"><Skeleton className="h-4 w-16" /><Skeleton className="h-11 w-24" /><Skeleton className="h-11 w-20" /></div>}
        {dietary.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dietary filters">
            <span className="label-mono mr-1 text-text-muted">Dietary</span>
            {dietary.map((t) => <Chip key={t.id} active={tag === t.slug} onClick={() => update({ tag: tag === t.slug ? null : t.slug })}>{t.name}</Chip>)}
          </div>
        )}

        <p className="label-mono text-text-muted" role="status" aria-live="polite">{items.loading && !items.data ? 'Loading dishes…' : `${total} ${total === 1 ? 'dish' : 'dishes'}${filtered ? ' match your filters' : ''}`}</p>

        {items.error && !items.data ? <ErrorState message={messageFor(items.error)} onRetry={items.refetch} />
          : items.loading && !items.data ? (view === 'grid'
            ? <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <DishCardSkeleton key={i} />)}</div>
            : <div className="border-t-2 border-text">{Array.from({ length: 6 }, (_, i) => <DishLineSkeleton key={i} />)}</div>)
          : total === 0 ? (
            filtered
              ? <EmptyState icon={<SearchIcon size={32} />} title="No dishes match those filters" description="Try a different search or clear the filters." action={<Button variant="secondary" onClick={() => { clearTimeout(searchTimer.current); setSearch(''); setParams({}, { replace: true }); }}>Clear filters</Button>} />
              : <EmptyState icon={<UtensilsIcon size={32} />} title="Our menu is being prepared" description="Check back soon. We are getting everything ready." />
          ) : (
            <>
              <h2 className="sr-only">Dishes</h2>
              {view === 'grid' ? (
                <div className={cx('grid gap-6 transition-opacity sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4', items.loading && 'opacity-60')} aria-busy={items.loading || undefined}>
                  {items.data!.items.map((it, i) => <DishCard key={it.id} item={it} priority={i < 2} onOpen={(slug) => update({ dish: slug }, false)} />)}
                </div>
              ) : (
                <div className={cx('border-t-2 border-text transition-opacity xl:columns-2 xl:gap-16 [&>article]:break-inside-avoid', items.loading && 'opacity-60')} aria-busy={items.loading || undefined}>
                  {items.data!.items.map((it, i) => <DishLine key={it.id} item={it} index={(page - 1) * PAGE_SIZE + i} priority={i < 2} onOpen={(slug) => update({ dish: slug }, false)} />)}
                </div>
              )}
              <Pagination page={page} pageCount={items.data!.totalPages} onPageChange={(p) => { update({ page: p > 1 ? String(p) : null }, false); window.scrollTo(0, 0); }} />
            </>
          )}
      </div>
      {dish && <DishDialog slug={dish} onClose={() => update({ dish: null }, false)} />}
    </div>
  );
}
