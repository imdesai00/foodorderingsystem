import { Link } from 'react-router';
import { Badge, Button, DataTable, EmptyState, type Column } from '@/components/ui';
import { AdminPage, FilterBar } from '@/admin/components';
import { pageOf, usePolledQuery, useUrlState } from '@/admin/hooks';
import { customerPath, parseSort, serializeSort, sortCustomers, type Customer } from '@/admin/customers/logic';
import { useSettings } from '@/context/SettingsContext';
import { useDebounced } from '@/hooks/useDebounced';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { formatDate, money } from '@/lib/format';
import type { Page } from '@/lib/types';

const LIMIT = 20;

export default function Customers() {
  const s = useSettings();
  const [f, setF] = useUrlState({ q: '', registered: '', vip: '', sort: '', page: '1' });
  const page = pageOf(f.page);
  const q = useDebounced(f.q.trim(), 300);
  const registered = f.registered === 'true' || f.registered === 'false' ? f.registered : '';
  const vip = f.vip === 'true' || f.vip === 'false' ? f.vip : '';
  const sort = parseSort(f.sort);

  const res = usePolledQuery<Page<Customer>>((signal) => api.get('/api/admin/customers', { query: { q, registered, vip, page, limit: LIMIT }, signal }), [q, registered, vip, page]);
  const rows = sortCustomers(res.data?.items ?? [], sort);
  const filtered = !!(f.q || registered || vip);
  const clear = () => setF({ q: '', registered: '', vip: '' });

  const columns: Column<Customer>[] = [
    { key: 'name', header: 'Name', sortable: true, cell: (c) => <Link to={customerPath(c.key)} className="font-medium">{c.name}</Link> },
    { key: 'email', header: 'Email', sortable: true, hideOnMobile: true, cell: (c) => <span className="break-all">{c.email}</span> },
    { key: 'orders', header: 'Orders', sortable: true, align: 'right', cell: (c) => c.orderCount },
    { key: 'spend', header: 'Lifetime spend', sortable: true, align: 'right', cell: (c) => money(c.lifetimeSpendCents, c.currency, s.locale) },
    { key: 'last', header: 'Last order', sortable: true, hideOnMobile: true, cell: (c) => (c.lastOrderAt ? formatDate(c.lastOrderAt, s.locale) : 'Never') },
    { key: 'vip', header: 'VIP', cell: (c) => (c.isVip ? <Badge tone="accent">VIP</Badge> : <span className="text-text-muted">No</span>) },
    { key: 'status', header: 'Status', cell: (c) => (!c.registered ? <Badge>Guest</Badge> : c.isActive === false ? <Badge tone="error">Deactivated</Badge> : <Badge tone="success">Registered</Badge>) },
  ];

  return (
    <AdminPage title="Customers" description="Registered customers and guests, grouped by email.">
      <FilterBar search={f.q} onSearch={(v) => setF({ q: v })} searchLabel="Search by name, email or phone"
        selects={[
          { label: 'Account', value: registered, onChange: (v) => setF({ registered: v }), options: [{ value: '', label: 'All customers' }, { value: 'true', label: 'Registered' }, { value: 'false', label: 'Guests' }] },
          { label: 'VIP', value: vip, onChange: (v) => setF({ vip: v }), options: [{ value: '', label: 'Everyone' }, { value: 'true', label: 'VIP only' }, { value: 'false', label: 'Not VIP' }] },
        ]}
        dirty={filtered} onClear={clear} />
      <div aria-live="polite">
        <DataTable<Customer> caption="Customers" columns={columns} rows={rows} rowKey={(c) => c.key}
          loading={res.loading} error={res.error && !res.data ? messageFor(res.error) : null} onRetry={res.refetch}
          sort={sort} onSortChange={(next) => setF({ sort: serializeSort(next), page: f.page })}
          page={page} pageCount={res.data?.totalPages ?? 1} onPageChange={(p) => setF({ page: String(p) })}
          empty={<EmptyState title={filtered ? 'No customers match' : 'No customers yet'} description={filtered ? 'Clear the filters to see everyone.' : 'Customers appear after their first order or sign-up.'} action={filtered ? <Button variant="secondary" onClick={clear}>Clear filters</Button> : undefined} />} />
        {res.data && res.data.totalPages > 1 && sort && <p className="mt-2 text-sm text-text-muted">Sorting applies to the customers on this page.</p>}
      </div>
    </AdminPage>
  );
}
