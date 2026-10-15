import type { Model } from 'mongoose';

export interface Page<T> { items: T[]; page: number; limit: number; total: number; totalPages: number }

export const pageOf = <T>(items: T[], total: number, page: number, limit: number): Page<T> => ({ items, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });

/** Parses "?sort=-createdAt" against a whitelist; unknown fields fall back to the default. */
export function parseSort(sort: string | undefined, allowed: readonly string[], fallback: Record<string, 1 | -1>): Record<string, 1 | -1> {
  if (!sort) return fallback;
  const dir = sort.startsWith('-') ? -1 : 1;
  const field = sort.replace(/^-/, '');
  return allowed.includes(field) ? { [field]: dir, _id: dir } : fallback;
}

export async function paginate<T, D>(
  model: Model<D>, filter: Record<string, unknown>, opts: { page: number; limit: number; sort: Record<string, 1 | -1> }, map: (doc: never) => T,
): Promise<Page<T>> {
  const [docs, total] = await Promise.all([
    model.find(filter).sort(opts.sort).skip((opts.page - 1) * opts.limit).limit(opts.limit),
    model.countDocuments(filter),
  ]);
  return pageOf(docs.map((d) => map(d as never)), total, opts.page, opts.limit);
}
