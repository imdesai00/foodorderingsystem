import { useState } from 'react';
import { CheckIcon, EmptyState, ErrorState, ImageIcon, ImageWithPlaceholder, Input, Pagination, Skeleton } from '@/components/ui';
import { messageFor } from '@/lib/errors';
import { cx } from '@/lib/format';
import { useMediaList } from './useMediaList';
import type { MediaItem } from './upload';

/** Selectable grid of library images with search and pagination, for the pickers. */
export function LibraryGrid({ selectedIds, onSelect }: { selectedIds: ReadonlySet<string>; onSelect: (m: MediaItem) => void }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const { data, error, loading, refetch } = useMediaList(page, q);

  return (
    <div className="space-y-4">
      <label className="block text-sm">
        <span className="sr-only">Search images by description</span>
        <Input type="search" placeholder="Search images by description" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </label>
      <div aria-live="polite" aria-busy={loading || undefined}>
        {error !== undefined && !data ? <ErrorState message={messageFor(error)} onRetry={refetch} />
          : !data ? <div role="status" aria-label="Loading images" className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-square w-full rounded-lg" />)}</div>
          : data.items.length === 0 ? <EmptyState icon={<ImageIcon size={28} />} title={q ? 'No images match' : 'No images yet'} description={q ? 'Try a different search.' : 'Use the Upload tab to add your first image.'} />
          : (
            <ul className="grid grid-cols-2 gap-3 p-0 sm:grid-cols-3 md:grid-cols-4">
              {data.items.map((m) => {
                const on = selectedIds.has(m.id);
                return (
                  <li key={m.id} className="list-none">
                    <button type="button" aria-pressed={on} aria-label={`${m.alt || 'Untitled image'} (${m.width} by ${m.height})`} onClick={() => onSelect(m)}
                      className={cx('relative block w-full overflow-hidden rounded-lg border-2 text-left transition-colors', on ? 'border-primary' : 'border-border hover:border-border-strong')}>
                      <ImageWithPlaceholder media={m} alt="" sizes="200px" className="aspect-square w-full" />
                      {on && <span className="absolute right-2 top-2 rounded-full bg-primary p-1 text-primary-foreground"><CheckIcon size={16} aria-hidden="true" /></span>}
                      <span className="block truncate px-2 py-1.5 text-sm text-text-muted">{m.alt || 'No description'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
      </div>
      {data && data.totalPages > 1 && <Pagination page={page} pageCount={data.totalPages} onPageChange={setPage} />}
    </div>
  );
}
