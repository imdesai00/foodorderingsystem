import { EmptyState, ErrorState, Pagination, Skeleton, Badge, Button } from '@/components/ui';
import { AdminPage, FilterBar } from '@/admin/components';
import { pageOf, usePolledQuery, useUrlState } from '@/admin/hooks';
import { useAdmin } from '@/admin/AdminContext';
import { MessageDetail } from '@/admin/inbox/Detail';
import { CONTACT_LABEL, CONTACT_TONE, FILTERS, isContactStatus, snippet, type ContactMessage } from '@/admin/inbox/logic';
import { useSettings } from '@/context/SettingsContext';
import { useDebounced } from '@/hooks/useDebounced';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { cx, formatDateTime } from '@/lib/format';
import type { Page } from '@/lib/types';

const LIMIT = 20;

export default function Inbox() {
  const s = useSettings();
  const { refreshSummary } = useAdmin();
  const [f, setF] = useUrlState({ status: '', q: '', page: '1', id: '' });
  const status = isContactStatus(f.status) ? f.status : '';
  const page = pageOf(f.page);
  const q = useDebounced(f.q.trim(), 300);

  const list = usePolledQuery<Page<ContactMessage>>((signal) => api.get('/api/admin/contact', { query: { status, q, page, limit: LIMIT }, signal }), [status, q, page]);
  const unread = usePolledQuery<Page<ContactMessage>>((signal) => api.get('/api/admin/contact', { query: { status: 'new', limit: 1 }, signal }), ['unread']);
  const unreadCount = unread.data?.total;
  const filtered = !!(status || f.q);

  const changed = () => { list.refetch(); unread.refetch(); void refreshSummary(); };
  const select = (id: string) => setF({ id, page: f.page });

  return (
    <AdminPage title="Inbox" description={unreadCount === undefined ? 'Messages from the contact form.' : `${unreadCount} unread ${unreadCount === 1 ? 'message' : 'messages'}`}>
      <FilterBar search={f.q} onSearch={(v) => setF({ q: v })} searchLabel="Search messages"
        selects={[{ label: 'Show', value: status, onChange: (v) => setF({ status: v }), options: FILTERS }]}
        dirty={filtered} onClear={() => setF({ q: '', status: '' })} />
      <p className="sr-only" aria-live="polite">{unreadCount === undefined ? '' : `${unreadCount} unread`}</p>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className={cx('min-w-0', f.id && 'max-lg:hidden')} aria-live="polite">
          {list.error && !list.data ? <ErrorState message={messageFor(list.error)} onRetry={list.refetch} />
            : list.loading ? <ul className="space-y-2" aria-busy="true">{[0, 1, 2, 3, 4].map((i) => <li key={i}><Skeleton className="h-16" /></li>)}</ul>
            : !list.data || list.data.items.length === 0
              ? <EmptyState title={filtered ? 'No messages match' : 'No messages yet'} description={filtered ? 'Clear the filters to see everything.' : 'Messages sent from the contact form appear here.'} action={filtered ? <Button variant="secondary" onClick={() => setF({ q: '', status: '' })}>Clear filters</Button> : undefined} />
              : (
                <>
                  <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface-raised" aria-label="Messages">
                    {list.data.items.map((m) => (
                      <li key={m.id}>
                        <button type="button" onClick={() => select(m.id)} aria-current={f.id === m.id ? 'true' : undefined}
                          className={cx('flex min-h-touch w-full flex-col gap-1 px-4 py-3 text-left hover:bg-surface', f.id === m.id && 'bg-primary/5')}>
                          <span className="flex items-center gap-2">
                            {m.status === 'new' && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />}
                            <span className={cx('min-w-0 flex-1 truncate', m.status === 'new' ? 'font-semibold' : 'font-medium')}>{m.name}{m.status === 'new' && <span className="sr-only"> (unread)</span>}</span>
                            <Badge tone={CONTACT_TONE[m.status]}>{CONTACT_LABEL[m.status]}</Badge>
                          </span>
                          <span className="truncate text-sm text-text-muted">{snippet(m.message)}</span>
                          <span className="text-xs text-text-muted">{formatDateTime(m.createdAt, s.locale)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <Pagination page={page} pageCount={list.data.totalPages} onPageChange={(p) => setF({ page: String(p) })} className="mt-4" />
                </>
              )}
        </div>
        <div className={cx('min-w-0', !f.id && 'max-lg:hidden')}>
          {f.id
            ? <MessageDetail key={f.id} id={f.id} onBack={() => setF({ id: '', page: f.page })} onChanged={changed} />
            : <EmptyState title="Select a message" description="Pick a message from the list to read and reply." />}
        </div>
      </div>
    </AdminPage>
  );
}
