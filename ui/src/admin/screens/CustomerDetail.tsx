import { Link, useParams } from 'react-router';
import { Badge, Breadcrumbs, Card, DataTable, EmptyState, ErrorState, Skeleton, type Column } from '@/components/ui';
import { Detail, AdminPage } from '@/admin/components';
import { StatusBadge } from '@/components/OrderParts';
import { useSettings } from '@/context/SettingsContext';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { isCode, messageFor } from '@/lib/errors';
import { formatDate, formatDateTime, money } from '@/lib/format';
import type { Dto } from '@/lib/types';

type Data = Dto<'CustomerDetailDto'>;
type Order = Data['orders'][number];

export default function CustomerDetail() {
  const { key = '' } = useParams();
  const s = useSettings();
  const q = useQuery<Data>((signal) => api.get(`/api/admin/customers/${encodeURIComponent(key)}`, { signal }), [key], { enabled: !!key });
  const crumbs = [{ label: 'Customers', to: '/admin/customers' }, { label: q.data?.customer.name ?? 'Customer' }];

  if (q.error && !q.data) {
    return (
      <AdminPage title="Customer">
        <Breadcrumbs items={crumbs} />
        {isCode(q.error, 'NOT_FOUND') ? <EmptyState title="Customer not found" description="They may have no orders left, or the link is out of date." action={<Link to="/admin/customers">Back to customers</Link>} /> : <ErrorState message={messageFor(q.error)} onRetry={q.refetch} />}
      </AdminPage>
    );
  }
  if (!q.data) return <AdminPage title="Customer"><Breadcrumbs items={crumbs} /><div aria-busy="true" className="space-y-3"><Skeleton className="h-32" /><Skeleton className="h-48" /></div></AdminPage>;

  const { customer: c, orders, savedAddresses } = q.data;
  const columns: Column<Order>[] = [
    { key: 'n', header: 'Order', cell: (o) => <Link to={`/admin/orders?order=${o.id}`} className="font-medium">{o.orderNumber}</Link> },
    { key: 'date', header: 'Placed', cell: (o) => formatDateTime(o.createdAt, s.locale) },
    { key: 'items', header: 'Items', hideOnMobile: true, align: 'right', cell: (o) => o.items.reduce((n, i) => n + i.quantity, 0) },
    { key: 'f', header: 'Fulfillment', hideOnMobile: true, cell: (o) => (o.fulfillment === 'pickup' ? 'Pickup' : 'Delivery') },
    { key: 'total', header: 'Total', align: 'right', cell: (o) => money(o.totalCents, o.currency, s.locale) },
    { key: 'status', header: 'Status', cell: (o) => <StatusBadge status={o.status} /> },
  ];

  return (
    <AdminPage title={c.name} description={c.registered ? 'Registered customer' : 'Guest (grouped by email)'}
      actions={<>{c.isVip && <Badge tone="accent">VIP</Badge>}{!c.registered && <Badge>Guest</Badge>}{c.registered && c.isActive === false && <Badge tone="error">Deactivated</Badge>}</>}>
      <Breadcrumbs items={crumbs} />
      <Card as="section" aria-label="Profile" className="p-4">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Detail label="Email"><a href={`mailto:${c.email}`}>{c.email}</a></Detail>
          <Detail label="Phone">{c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : 'Not given'}</Detail>
          <Detail label="Customer since">{c.createdAt ? formatDate(c.createdAt, s.locale) : 'Guest orders only'}</Detail>
          <Detail label="Orders">{c.orderCount}</Detail>
          <Detail label="Lifetime spend">{money(c.lifetimeSpendCents, c.currency, s.locale)}</Detail>
          <Detail label="Last order">{c.lastOrderAt ? formatDateTime(c.lastOrderAt, s.locale) : 'Never'}</Detail>
        </dl>
      </Card>
      {savedAddresses.length > 0 && (
        <section aria-labelledby="addr-h"><h2 id="addr-h" className="mb-2 text-lg">Saved addresses</h2>
          <ul className="grid gap-3 sm:grid-cols-2">{savedAddresses.map((a) => (
            <li key={a.id}><Card className="p-3"><p className="font-medium">{a.label}</p><p className="text-sm text-text-muted">{[a.line1, a.line2, a.city, a.postalCode].filter(Boolean).join(', ')}</p></Card></li>
          ))}</ul>
        </section>
      )}
      <section aria-labelledby="orders-h">
        <h2 id="orders-h" className="mb-2 text-lg">Order history</h2>
        <DataTable<Order> caption={`Orders by ${c.name}`} columns={columns} rows={orders} rowKey={(o) => o.id}
          empty={<EmptyState title="No orders" description="This customer has not placed an order yet." />} />
        {orders.length >= 100 && <p className="mt-2 text-sm text-text-muted">Showing the 100 most recent orders.</p>}
      </section>
    </AdminPage>
  );
}
