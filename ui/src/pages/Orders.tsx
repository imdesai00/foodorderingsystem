import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { StatusBadge } from '@/components/OrderParts';
import { PageHeader } from '@/components/PageHeader';
import { Button, DataTable, EmptyState, FormField, MailIcon, PackageIcon, Select, type Column } from '@/components/ui';
import { ORDER_STATUSES } from '@gl/shared';
import { useSettings } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { isCode, messageFor } from '@/lib/errors';
import { formatDateTime, money } from '@/lib/format';
import type { Order, Page } from '@/lib/types';
import { statusLabel } from '@/components/OrderParts';

const PAGE_SIZE = 10;

export function VerifyNotice() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const resend = async () => { setBusy(true); try { await api.post('/api/auth/resend-verification'); toast.success('We sent you a new verification email.'); } catch (e) { toast.error(messageFor(e)); } finally { setBusy(false); } };
  return (
    <EmptyState icon={<MailIcon size={32} />} title="Please verify your email to see your orders"
      description="For your privacy, order history is only shown to verified accounts. Open the link we emailed you. Your tracking links from order emails keep working either way."
      action={<Button onClick={() => void resend()} loading={busy} loadingLabel="Sending">Send me a new link</Button>} />
  );
}

export default function Orders() {
  usePageMeta({ title: 'My orders', noindex: true });
  const s = useSettings();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const q = useQuery((signal) => api.get<Page<Order>>('/api/orders/me', { signal, query: { status, page, limit: PAGE_SIZE } }), [status, page]);
  const unverified = isCode(q.error, 'EMAIL_NOT_VERIFIED');
  const update = (patch: Record<string, string | null>) => setParams((p) => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k); } return n; }, { replace: true });

  const columns: Column<Order>[] = [
    { key: 'orderNumber', header: 'Order', cell: (o) => <Link to={`/orders/${o.id}`} className="font-medium underline">{o.orderNumber}</Link> },
    { key: 'date', header: 'Placed', cell: (o) => formatDateTime(o.createdAt, s.locale), hideOnMobile: true },
    { key: 'items', header: 'Items', cell: (o) => o.items.map((i) => `${i.quantity}× ${i.name}`).join(', '), className: 'max-w-xs truncate' },
    { key: 'total', header: 'Total', align: 'right', cell: (o) => money(o.totalCents, o.currency, s.locale) },
    { key: 'status', header: 'Status', cell: (o) => <StatusBadge status={o.status} /> },
  ];

  return (
    <>
      <PageHeader title="My orders" />
      <div className="container-page space-y-6 py-10">
        {unverified ? <VerifyNotice /> : (
          <>
            <FormField label="Filter by status" className="max-w-xs">{(p) => <Select {...p} value={status} onChange={(e) => update({ status: e.target.value || null, page: null })} placeholder="All orders" options={ORDER_STATUSES.map((v) => ({ value: v, label: statusLabel(v) }))} />}</FormField>
            <DataTable caption="Your orders" columns={columns} rows={q.data?.items ?? []} rowKey={(o) => o.id} loading={q.loading && !q.data} error={q.error ? messageFor(q.error) : null} onRetry={q.refetch}
              onRowActivate={(o) => navigate(`/orders/${o.id}`)} page={page} pageCount={q.data?.totalPages ?? 1} onPageChange={(p) => update({ page: p > 1 ? String(p) : null })}
              empty={<EmptyState icon={<PackageIcon size={32} />} title={status ? 'No orders with that status' : 'No orders yet'} description={status ? 'Try a different filter.' : 'When you place an order it will show up here.'} action={status ? <Button variant="secondary" onClick={() => update({ status: null })}>Clear filter</Button> : <Link to="/menu" className="font-medium underline">Browse the menu</Link>} />} />
          </>
        )}
      </div>
    </>
  );
}
