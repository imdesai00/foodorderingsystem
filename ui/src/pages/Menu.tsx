import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useCart } from '@/cart/CartContext';
import { DishCard, DishCardSkeleton, Price } from '@/components/DishCard';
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

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={active} onClick={onClick} className={cx('inline-flex min-h-touch shrink-0 items-center rounded-full border px-4 text-sm font-medium transition-colors', active ? 'border-primary bg-primary text-primary-foreground' : 'border-border-strong bg-surface-raised text-text hover:bg-surface')}>{children}</button>;
}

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
      footer={d ? <div className="flex flex-wrap items-center justify-between gap-3"><Price item={d} className="text-xl" /><div className="flex flex-wrap items-center gap-3"><QuantityStepper label={`${d.name} quantity`} value={qty} onChange={setQty} /><Button disabled={!s.ordersOpen} onClick={() => { cart.addDish(d, qty); onClose(); }}>Add to cart</Button></div></div> : undefined}>
      {dish.loading && !d ? <div className="space-y-4" aria-busy="true"><div className="skeleton aspect-[4/3] w-full" /><div className="skeleton h-5 w-2/3" /><div className="skeleton h-5 w-full" /></div>
        : dish.error && !d ? <ErrorState message={messageFor(dish.error)} onRetry={dish.refetch} />
        : d ? (
          <div className="space-y-5">
            {d.images.length > 0 && (
              <div className="space-y-2">
                <ImageWithPlaceholder media={d.images[active]} sizes="(min-width: 768px) 700px, 100vw" priority className="aspect-[4/3] w-full rounded-lg" />
                {d.images.length > 1 && <ul className="flex gap-2" aria-label="More photos">{d.images.map((m, i) => <li key={m.id}><button type="button" aria-label={`Show photo ${i + 1}`} aria-pressed={i === active} onClick={() => setActive(i)} className={cx('overflow-hidden rounded border-2', i === active ? 'border-primary' : 'border-transparent')}><ImageWithPlaceholder media={m} alt="" sizes="64px" className="h-14 w-14" /></button></li>)}</ul>}
              </div>
            )}
            {d.badge && <Badge tone="accent">{d.badge}</Badge>}
            {d.description && <p className="text-lg">{d.description}</p>}
            {(d.servesMin || d.servesMax) && <p className="text-sm text-text-muted">Serves {d.servesMin === d.servesMax || !d.servesMax ? d.servesMin : `${d.servesMin}–${d.servesMax}`}</p>}
            {d.tags.length > 0 && <div><h3 className="mb-2 font-sans text-sm font-semibold">Dietary</h3><ul className="flex flex-wrap gap-2">{d.tags.map((t) => <li key={t.id}><Badge className="border-secondary/30 bg-secondary/10 text-secondary">{t.name}</Badge></li>)}</ul></div>}
            {d.allergens.length > 0 && <div><h3 className="mb-2 font-sans text-sm font-semibold">Allergens</h3><ul className="flex flex-wrap gap-2">{d.allergens.map((t) => <li key={t.id}><Badge tone="warning">{t.name}</Badge></li>)}</ul></div>}
            {d.ingredients.length > 0 && <div><h3 className="mb-2 font-sans text-sm font-semibold">Ingredients</h3><p className="text-text-muted">{d.ingredients.join(', ')}</p></div>}
            {!s.ordersOpen && <p role="status" className="rounded bg-warning/10 p-3 text-sm font-medium text-warning-ink">{s.closedMessage || 'We are not taking orders right now.'}</p>}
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
  const view = params.get('view') === 'list' ? 'list' : 'grid';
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
      <div className="border-b border-border bg-surface"><div className="container-page py-10"><h1>Our menu</h1>{!s.ordersOpen && <p role="status" className="mt-4 inline-block rounded-lg bg-warning/10 px-4 py-3 font-medium text-warning-ink">{s.closedMessage || 'We are not taking orders right now. You can still browse the menu.'}</p>}</div></div>

      {/* While the categories load the bar keeps its height with placeholder chips, so the page below does not jump when they arrive. */}
      {categories.loading && !categories.data ? (
        <div className="sticky top-16 z-30 border-b border-border bg-background/90 backdrop-blur-md" aria-hidden="true">
          <div className="container-page flex gap-2 py-3">{['w-16', 'w-24', 'w-20', 'w-28'].map((w) => <Skeleton key={w} className={`h-11 rounded-full ${w}`} />)}</div>
        </div>
      ) : (categories.data?.length ?? 0) > 0 && (
        <div className="sticky top-16 z-30 border-b border-border bg-background/90 backdrop-blur-md">
          <nav aria-label="Menu categories" className="container-page flex gap-2 overflow-x-auto py-3">
            <Chip active={!category} onClick={() => update({ category: null })}>All</Chip>
            {categories.data!.map((c) => <Chip key={c.id} active={category === c.slug} onClick={() => update({ category: c.slug })}>{c.name}</Chip>)}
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
            <IconButton label="Grid view" variant="secondary" aria-pressed={view === 'grid'} onClick={() => update({ view: null }, false)} className={view === 'grid' ? '!border-primary !text-primary' : ''}><GridIcon /></IconButton>
            <IconButton label="List view" variant="secondary" aria-pressed={view === 'list'} onClick={() => update({ view: 'list' }, false)} className={view === 'list' ? '!border-primary !text-primary' : ''}><ListIcon /></IconButton>
          </div>
        </div>

        {tags.loading && !tags.data && <div className="flex items-center gap-2" aria-hidden="true"><Skeleton className="h-4 w-16" /><Skeleton className="h-11 w-24 rounded-full" /><Skeleton className="h-11 w-20 rounded-full" /></div>}
        {dietary.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dietary filters">
            <span className="text-sm font-medium text-text-muted">Dietary:</span>
            {dietary.map((t) => <Chip key={t.id} active={tag === t.slug} onClick={() => update({ tag: tag === t.slug ? null : t.slug })}>{t.name}</Chip>)}
          </div>
        )}

        <p className="text-sm text-text-muted" role="status" aria-live="polite">{items.loading && !items.data ? 'Loading dishes…' : `${total} ${total === 1 ? 'dish' : 'dishes'}${filtered ? ' match your filters' : ''}`}</p>

        {items.error && !items.data ? <ErrorState message={messageFor(items.error)} onRetry={items.refetch} />
          : items.loading && !items.data ? <div className={cx('grid gap-5', view === 'grid' ? 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4' : 'grid-cols-1')}>{Array.from({ length: 8 }, (_, i) => <DishCardSkeleton key={i} view={view} />)}</div>
          : total === 0 ? (
            filtered
              ? <EmptyState icon={<SearchIcon size={32} />} title="No dishes match those filters" description="Try a different search or clear the filters." action={<Button variant="secondary" onClick={() => { clearTimeout(searchTimer.current); setSearch(''); setParams({}, { replace: true }); }}>Clear filters</Button>} />
              : <EmptyState icon={<UtensilsIcon size={32} />} title="Our menu is being prepared" description="Check back soon. We are getting everything ready." />
          ) : (
            <>
              <h2 className="sr-only">Dishes</h2>
              <div className={cx('grid gap-5 transition-opacity', view === 'grid' ? 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4' : 'grid-cols-1', items.loading && 'opacity-60')} aria-busy={items.loading || undefined}>
                {items.data!.items.map((it, i) => <DishCard key={it.id} item={it} view={view} priority={i < 2} onOpen={(slug) => update({ dish: slug }, false)} />)}
              </div>
              <Pagination page={page} pageCount={items.data!.totalPages} onPageChange={(p) => { update({ page: p > 1 ? String(p) : null }, false); window.scrollTo(0, 0); }} />
            </>
          )}
      </div>
      {dish && <DishDialog slug={dish} onClose={() => update({ dish: null }, false)} />}
    </div>
  );
}
