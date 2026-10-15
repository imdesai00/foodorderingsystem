import { useState } from 'react';
import { AdminPage, FilterBar } from '@/admin/components';
import { pageOf, useUrlState } from '@/admin/hooks';
import { CropUploader } from '@/admin/media/CropUploader';
import { MediaTile } from '@/admin/media/MediaTile';
import { useMediaList } from '@/admin/media/useMediaList';
import type { MediaItem } from '@/admin/media/upload';
import { Button, EmptyState, ErrorState, ImageIcon, Modal, Pagination, PlusIcon, Skeleton } from '@/components/ui';
import { messageFor } from '@/lib/errors';

const DEFAULTS = { q: '', page: '1' };

export default function Media() {
  const [f, setF] = useUrlState(DEFAULTS);
  const page = pageOf(f.page);
  const list = useMediaList(page, f.q);
  const [uploading, setUploading] = useState(false);
  const filtersActive = !!f.q;

  return (
    <AdminPage title="Media library" description="Images used on dishes, the home page and settings. Deleting is blocked while an image is in use."
      actions={<Button leadingIcon={<PlusIcon size={18} />} onClick={() => setUploading(true)}>Upload image</Button>}>
      <FilterBar search={f.q} onSearch={(v) => setF({ q: v })} searchLabel="Search images by description" dirty={filtersActive} onClear={() => setF({ q: '' })} />
      <div aria-live="polite" aria-busy={(list.loading && !list.data) || undefined}>
        {list.error !== undefined && !list.data ? <ErrorState message={messageFor(list.error)} onRetry={list.refetch} />
          : !list.data ? <div role="status" aria-label="Loading images" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-60 w-full rounded-lg" />)}</div>
          : list.data.items.length === 0 ? (
            <EmptyState icon={<ImageIcon size={32} />} title={filtersActive ? 'No images match' : 'No images yet'} description={filtersActive ? 'Try a different search.' : 'Upload your first image to use it on dishes and pages.'}
              action={filtersActive ? <Button variant="secondary" onClick={() => setF({ q: '' })}>Clear search</Button> : <Button onClick={() => setUploading(true)}>Upload image</Button>} />
          ) : (
            <ul aria-label="Images" className="grid gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
              {list.data.items.map((m) => <MediaTile key={m.id} media={m} onChanged={list.refetch} />)}
            </ul>
          )}
      </div>
      {list.data && list.data.totalPages > 1 && <Pagination page={page} pageCount={list.data.totalPages} onPageChange={(p) => setF({ page: String(p) })} />}

      <Modal open={uploading} onClose={() => setUploading(false)} title="Upload image" size="lg" closeOnBackdrop={false}>
        <CropUploader onCancel={() => setUploading(false)} onUploaded={(_m: MediaItem) => { setUploading(false); setF({ q: '', page: '1' }); list.refetch(); }} />
      </Modal>
    </AdminPage>
  );
}
