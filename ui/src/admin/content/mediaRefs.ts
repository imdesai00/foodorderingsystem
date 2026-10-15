import { api } from '@/lib/api';
import type { MediaRef, Page } from '@/lib/types';

const PAGE = 100;
const MAX_PAGES = 30;

/**
 * The admin DTOs carry only media ids, but the image pickers and previews need the full reference (url, alt, variants).
 * Resolves them by walking the media library (newest first) until every requested id is found.
 */
export async function resolveMediaRefs(ids: readonly (string | null | undefined)[], signal?: AbortSignal): Promise<Record<string, MediaRef>> {
  const wanted = new Set(ids.filter((x): x is string => !!x));
  const found: Record<string, MediaRef> = {};
  for (let page = 1; wanted.size > 0 && page <= MAX_PAGES; page++) {
    const res = await api.get<Page<MediaRef>>('/api/admin/media', { query: { page, limit: PAGE }, signal });
    for (const m of res.items) if (wanted.delete(m.id)) found[m.id] = m;
    if (page >= res.totalPages) break;
  }
  return found;
}

/** Same, but a failure (offline, no permission) yields no references instead of an error: the pickers just start empty. */
export const resolveMediaRefsSafe = (ids: readonly (string | null | undefined)[], signal?: AbortSignal): Promise<Record<string, MediaRef>> =>
  resolveMediaRefs(ids, signal).catch((e: unknown) => { if ((e as Error)?.name === 'AbortError') throw e; return {}; });

export async function resolveMediaRef(id: string | null | undefined, signal?: AbortSignal): Promise<MediaRef | null> {
  if (!id) return null;
  return (await resolveMediaRefsSafe([id], signal))[id] ?? null;
}
