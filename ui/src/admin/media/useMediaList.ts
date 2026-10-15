import { api } from '@/lib/api';
import { useQuery } from '@/hooks/useQuery';
import type { Page } from '@/lib/types';
import type { MediaItem } from './upload';

export const MEDIA_PAGE_SIZE = 24;

export function useMediaList(page: number, q: string, enabled = true) {
  return useQuery((signal) => api.get<Page<MediaItem>>('/api/admin/media', { query: { page, limit: MEDIA_PAGE_SIZE, q }, signal }), [page, q], { enabled });
}
