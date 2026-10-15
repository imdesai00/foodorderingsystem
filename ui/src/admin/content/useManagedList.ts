import { useState } from 'react';
import { useToast } from '@/context/ToastContext';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { idsOf, moveItem, orderChanged } from './reorder';

export interface ListItem { id: string; published: boolean; sortOrder: number }
export type ContentKind = 'testimonials' | 'faqs' | 'services';

const bySort = <T extends ListItem>(list: readonly T[]): T[] => [...list].sort((a, b) => a.sortOrder - b.sortOrder);

/**
 * A reorderable, publishable admin collection. All mutations are optimistic and roll back (with an error toast) when the API
 * refuses them. `GET/PATCH/DELETE /api/admin/<kind>` and `PATCH /api/admin/<kind>/reorder`.
 */
export function useManagedList<T extends ListItem>(kind: ContentKind, noun: string) {
  const toast = useToast();
  const query = useQuery((signal) => api.get<T[]>(`/api/admin/${kind}`, { signal }), [kind]);
  const [items, setItems] = useState<T[] | null>(null);
  const [source, setSource] = useState<T[] | undefined>();
  const [busy, setBusy] = useState<Set<string>>(new Set());
  if (query.data !== source) { setSource(query.data); setItems(query.data ? bySort(query.data) : null); }

  const markBusy = (id: string, on: boolean) => setBusy((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });

  const reorder = async (from: number, to: number) => {
    if (!items) return;
    const prev = items;
    const next = moveItem(prev, from, to);
    if (!orderChanged(prev, next)) return;
    setItems(next);
    try {
      await api.patch(`/api/admin/${kind}/reorder`, { ids: idsOf(next) });
      toast.success(`${noun} order saved.`);
    } catch (e) {
      setItems(prev);
      toast.error(messageFor(e));
    }
  };

  const setPublished = async (id: string, published: boolean) => {
    const before = items?.find((x) => x.id === id);
    if (!before || busy.has(id)) return;
    setItems((cur) => cur && cur.map((x) => (x.id === id ? { ...x, published } : x)));
    markBusy(id, true);
    try {
      const saved = await api.patch<T>(`/api/admin/${kind}/${id}`, { published });
      setItems((cur) => cur && cur.map((x) => (x.id === id ? saved : x)));
      toast.success(published ? `${noun} published.` : `${noun} hidden from the site.`);
    } catch (e) {
      setItems((cur) => cur && cur.map((x) => (x.id === id ? { ...x, published: before.published } : x)));
      toast.error(messageFor(e));
    } finally { markBusy(id, false); }
  };

  const remove = async (id: string): Promise<boolean> => {
    try {
      await api.delete(`/api/admin/${kind}/${id}`);
      setItems((cur) => cur && cur.filter((x) => x.id !== id));
      toast.success(`${noun} deleted.`);
      return true;
    } catch (e) {
      toast.error(messageFor(e));
      return false;
    }
  };

  /** After a create/update from the form: replace by id, or append a new item. */
  const upsert = (item: T) => setItems((cur) => (cur ? (cur.some((x) => x.id === item.id) ? cur.map((x) => (x.id === item.id ? item : x)) : [...cur, item]) : [item]));

  return { items, query, busy, reorder, setPublished, remove, upsert };
}
