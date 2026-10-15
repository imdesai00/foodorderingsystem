import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { useToast } from '@/context/ToastContext';
import { applyFlagOverrides, type Dish, type DishFlag, type Override } from './logic';

type Overrides = Record<string, Override<Partial<Record<DishFlag, boolean>>> | undefined>;
const PATH: Record<DishFlag, string> = { available: 'availability', featured: 'featured' };

/**
 * Optimistic availability/featured switches. The new value shows immediately; on failure it rolls back and a toast says why.
 * An override lives only while the server data it was made against is on screen, so a refetch replaces it with the truth.
 */
export function useFlagOverrides(data: unknown, refetch: () => void) {
  const toast = useToast();
  const [overrides, setOverrides] = useState<Overrides>({});
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const dataRef = useRef(data);
  useEffect(() => { dataRef.current = data; });

  const toggle = useCallback(async (dish: Dish, flag: DishFlag, value: boolean) => {
    const key = `${dish.id}:${flag}`;
    setPending((p) => new Set(p).add(key));
    setOverrides((o) => ({ ...o, [dish.id]: { base: dataRef.current, value: { ...o[dish.id]?.value, [flag]: value } } }));
    try {
      await api.patch(`/api/admin/menu/${dish.id}/${PATH[flag]}`, { [flag]: value });
      setOverrides((o) => ({ ...o, [dish.id]: { base: dataRef.current, value: { ...o[dish.id]?.value, [flag]: value } } }));
      toast.success(flag === 'available' ? `${dish.name} is now ${value ? 'available' : 'unavailable'}.` : `${dish.name} ${value ? 'is now featured' : 'is no longer featured'}.`);
      refetch();
    } catch (err) {
      setOverrides((o) => {
        const rest = { ...o[dish.id]?.value };
        delete rest[flag];
        return { ...o, [dish.id]: Object.keys(rest).length ? { base: o[dish.id]!.base, value: rest } : undefined };
      });
      toast.error(`Could not update ${dish.name}. ${messageFor(err)}`);
    } finally {
      setPending((p) => { const n = new Set(p); n.delete(key); return n; });
    }
  }, [refetch, toast]);

  const apply = useCallback((items: readonly Dish[]) => applyFlagOverrides(items, overrides, data), [overrides, data]);
  return { apply, toggle, isPending: (id: string, flag: DishFlag) => pending.has(`${id}:${flag}`) };
}
