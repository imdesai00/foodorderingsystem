import type { Dto } from '@/lib/types';
import type { SortState } from '@/components/ui';

export type Customer = Dto<'CustomerDto'>;
export const SORT_KEYS = ['name', 'email', 'orders', 'spend', 'last'] as const;
export type SortKey = (typeof SORT_KEYS)[number];

const VALUE: Record<SortKey, (c: Customer) => string | number | null> = {
  name: (c) => c.name.toLowerCase(), email: (c) => c.email, orders: (c) => c.orderCount, spend: (c) => c.lifetimeSpendCents, last: (c) => (c.lastOrderAt ? Date.parse(c.lastOrderAt) : null),
};

/** The API ignores `sort` for customers (it returns most-recent-order first), so the loaded page is ordered here. Missing values always sort last. */
export function sortCustomers(rows: Customer[], sort: SortState | undefined): Customer[] {
  if (!sort || !(SORT_KEYS as readonly string[]).includes(sort.key)) return rows;
  const val = VALUE[sort.key as SortKey];
  const dir = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = val(a); const y = val(b);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * dir;
  });
}

export const parseSort = (raw: string): SortState | undefined => {
  const [key, dir] = raw.split(':');
  return key && (SORT_KEYS as readonly string[]).includes(key) ? { key, dir: dir === 'desc' ? 'desc' : 'asc' } : undefined;
};
export const serializeSort = (s: SortState): string => `${s.key}:${s.dir}`;

export const customerPath = (key: string): string => `/admin/customers/${encodeURIComponent(key)}`;
