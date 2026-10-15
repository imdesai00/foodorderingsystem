import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button, Checkbox, ConfirmDialog, EmptyState, ErrorState, GridIcon, ListIcon, Pagination, PlusIcon, UtensilsIcon } from '@/components/ui';
import { AdminPage, FilterBar } from '@/admin/components';
import { pageOf, useUrlState } from '@/admin/hooks';
import { DishCards, DishListSkeleton, DishTable } from '@/admin/menu/DishViews';
import { DishDrawer } from '@/admin/menu/DishDrawer';
import { conflictText } from '@/admin/menu/errors';
import { arrayMove, mergeSubsetOrder, moveTarget, type Dish } from '@/admin/menu/logic';
import { useFlagOverrides } from '@/admin/menu/useFlagOverrides';
import { useSettings } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { cx } from '@/lib/format';
import type { Dto, Page, Tag } from '@/lib/types';

const PAGE_SIZE = 20;
const DEFAULTS = { q: '', category: '', available: '', deleted: '', view: 'table', page: '1' };

/** Every dish id in a category, in stored order (the list endpoint is capped at 100 per page). */
async function fetchCategoryIds(category: string): Promise<string[]> {
  const ids: string[] = [];
  for (let page = 1; ; page++) {
    const res = await api.get<Page<Dish>>('/api/admin/menu', { query: { category, page, limit: 100 } });
    ids.push(...res.items.map((d) => d.id));
    if (page >= res.totalPages) return ids;
  }
}

export default function Menu() {
  const settings = useSettings();
  const toast = useToast();
  const [f, setF] = useUrlState(DEFAULTS);
  const [params, setParams] = useSearchParams();
  const dishParam = params.get('dish');
  const page = pageOf(f.page);
  const deletedView = f.deleted === 'true';
  const view = f.view === 'cards' ? 'cards' : 'table';

  const list = useQuery((signal) => api.get<Page<Dish>>('/api/admin/menu', {
    query: { page, limit: PAGE_SIZE, q: f.q, category: f.category, available: f.available, deleted: deletedView ? 'true' : undefined }, signal,
  }), [page, f.q, f.category, f.available, f.deleted]);
  const cats = useQuery((signal) => api.get<Dto<'CategoryAdminDto'>[]>('/api/admin/categories', { signal }), []);
  const tags = useQuery((signal) => api.get<Tag[]>('/api/admin/tags', { signal }), []);
  const flags = useFlagOverrides(list.data, list.refetch);

  // Search box: typing is local and debounced into the URL so each keystroke is not a request.
  const [typed, setTyped] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onSearch = (v: string) => {
    setTyped(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { setF({ q: v.trim() }); setTyped(null); }, 300);
  };

  const setDish = useCallback((id: string | null) => {
    setParams((prev) => { const n = new URLSearchParams(prev); if (id) n.set('dish', id); else n.delete('dish'); return n; }, { replace: false });
  }, [setParams]);

  // After deleting the last row of a later page, step back to the last page that still exists.
  const totalPages = list.data?.totalPages;
  useEffect(() => {
    if (list.data && list.data.items.length === 0 && page > 1) setF({ page: String(Math.max(1, list.data.totalPages)) });
  }, [list.data, page, setF]);

  // ---- reorder ----
  const [order, setOrder] = useState<{ ids: string[]; base: unknown } | null>(null);
  const baseItems = list.data?.items ?? [];
  const shown = flags.apply(order && order.base === list.data ? order.ids.flatMap((id) => baseItems.find((d) => d.id === id) ?? []) : baseItems);
  const canReorder = !!f.category && !deletedView && shown.length > 1;
  const reorderBlocked = shown.length > 1 && !canReorder;

  const commitOrder = async (ids: string[]) => {
    setOrder({ ids, base: list.data });
    try {
      const all = await fetchCategoryIds(f.category);
      await api.patch('/api/admin/menu/reorder', { ids: mergeSubsetOrder(all, ids) });
      toast.success('New order saved.');
      list.refetch();
    } catch (err) {
      setOrder(null);
      toast.error(`Could not save the new order. ${messageFor(err)}`);
    }
  };
  const onReorder = (activeId: string, overId: string) => {
    const ids = shown.map((d) => d.id);
    commitOrder(arrayMove(ids, ids.indexOf(activeId), ids.indexOf(overId)));
  };
  const onMove = (id: string, dir: -1 | 1) => {
    const ids = shown.map((d) => d.id);
    const from = ids.indexOf(id);
    const to = moveTarget(from, dir, ids.length);
    if (to !== null) commitOrder(arrayMove(ids, from, to));
  };

  // ---- delete / restore ----
  const [toDelete, setToDelete] = useState<Dish | null>(null);
  const [deleting, setDeleting] = useState(false);
  const restore = useCallback(async (dish: Dish) => {
    try {
      await api.post(`/api/admin/menu/${dish.id}/restore`);
      toast.success(`Restored ${dish.name}.`);
      list.refetch();
    } catch (err) {
      toast.error(`Could not restore ${dish.name}. ${conflictText(err)}`);
    }
  }, [toast, list]);
  const confirmDelete = async () => {
    if (!toDelete) return;
    const dish = toDelete;
    setDeleting(true);
    try {
      await api.delete(`/api/admin/menu/${dish.id}`);
      setToDelete(null);
      toast.success(`Deleted ${dish.name}.`, { action: { label: 'Undo', onClick: () => { void restore(dish); } } });
      list.refetch();
    } catch (err) {
      toast.error(`Could not delete ${dish.name}. ${messageFor(err)}`);
    } finally { setDeleting(false); }
  };

  const filtersActive = !!(f.q || f.category || f.available || deletedView);
  const clear = () => { clearTimeout(timer.current); setTyped(null); setF({ q: '', category: '', available: '', deleted: '' }); };
  const categoryOptions = [{ value: '', label: 'All categories' }, ...(cats.data ?? []).map((c) => ({ value: c.id, label: c.name }))];
  const noCategories = cats.data !== undefined && cats.data.length === 0;

  const viewProps = {
    items: shown, locale: settings.locale, reorder: canReorder, isPending: flags.isPending, onToggle: flags.toggle,
    onOpen: (d: Dish) => { if (!d.deletedAt) setDish(d.id); }, onDelete: setToDelete, onRestore: restore, onReorder, onMove,
  };

  return (
    <AdminPage title="Menu" description="Dishes customers can order. Changes to availability apply straight away."
      actions={<Button leadingIcon={<PlusIcon size={18} />} onClick={() => setDish('new')} disabled={noCategories} title={noCategories ? 'Create a category first' : undefined}>New dish</Button>}>
      <FilterBar search={typed ?? f.q} onSearch={onSearch} searchLabel="Search dishes" dirty={filtersActive} onClear={clear}
        selects={[
          { label: 'Category', value: f.category, onChange: (v) => setF({ category: v }), options: categoryOptions },
          { label: 'Availability', value: f.available, onChange: (v) => setF({ available: v }), options: [{ value: '', label: 'All' }, { value: 'true', label: 'Available' }, { value: 'false', label: 'Unavailable' }] },
        ]}>
        <Checkbox label="Show deleted" checked={deletedView} onChange={(e) => setF({ deleted: e.target.checked ? 'true' : '' })} />
        <div role="group" aria-label="View" className="ml-auto flex overflow-hidden rounded-full border border-border-strong">
          {([['table', 'Table view', ListIcon], ['cards', 'Card view', GridIcon]] as const).map(([id, label, Icon]) => (
            <button key={id} type="button" aria-pressed={view === id} aria-label={label} onClick={() => setF({ view: id })}
              className={cx('inline-flex min-h-touch min-w-touch items-center justify-center', view === id ? 'bg-primary text-primary-foreground' : 'bg-surface-raised text-text hover:bg-surface')}><Icon size={18} /></button>
          ))}
        </div>
      </FilterBar>

      {deletedView && <p className="text-sm text-text-muted" role="note">Showing deleted dishes. Restore one to put it back on the menu.</p>}
      {reorderBlocked && !deletedView && <p className="text-sm text-text-muted" role="note">Choose a category to reorder dishes. Each category keeps its own order, so dragging across categories would be ambiguous.</p>}
      {canReorder && (f.q || f.available) && <p className="text-sm text-text-muted" role="note">Filters are on: dishes are reordered among themselves and dishes hidden by the filters keep their places.</p>}
      {canReorder && !(f.q || f.available) && <p className="text-sm text-text-muted" role="note">Drag the handle, or use the move up and down buttons, to reorder dishes in this category.</p>}

      <div aria-live="polite" aria-busy={(list.loading && !list.data) || undefined}>
        {list.error !== undefined && !list.data ? <ErrorState message={messageFor(list.error)} onRetry={list.refetch} />
          : !list.data ? <DishListSkeleton view={view} />
          : shown.length === 0 ? (
            <EmptyState icon={<UtensilsIcon size={32} />} title={filtersActive ? 'No dishes match' : 'No dishes yet'}
              description={filtersActive ? 'Try different filters.' : noCategories ? 'Create a category first, then add your first dish.' : 'Add your first dish to start taking orders.'}
              action={filtersActive ? <Button variant="secondary" onClick={clear}>Clear filters</Button> : noCategories ? undefined : <Button onClick={() => setDish('new')}>New dish</Button>} />
          ) : (
            <div className={cx(list.loading && 'opacity-70 transition-opacity')}>
              {view === 'cards' ? <DishCards {...viewProps} /> : <DishTable {...viewProps} />}
            </div>
          )}
        {list.error !== undefined && list.data && <p role="alert" className="mt-2 text-sm text-error">Could not refresh the list. {messageFor(list.error)}</p>}
      </div>
      {totalPages !== undefined && totalPages > 1 && <Pagination page={page} pageCount={totalPages} onPageChange={(p) => setF({ page: String(p) })} />}

      <DishDrawer dishId={dishParam} categories={cats.data ?? []} tags={tags.data ?? []} defaultCategoryId={f.category}
        onClose={() => setDish(null)} onSaved={() => { list.refetch(); setDish(null); }} />
      <ConfirmDialog open={!!toDelete} title="Delete this dish?" message={`${toDelete?.name ?? 'This dish'} will be removed from the menu. You can undo this right away, or restore it later from Show deleted.`}
        confirmLabel="Delete dish" loading={deleting} onCancel={() => setToDelete(null)} onConfirm={confirmDelete} />
    </AdminPage>
  );
}
