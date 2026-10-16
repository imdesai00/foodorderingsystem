import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useCart } from '@/cart/CartContext';
import { OrderSummary, OrderTimeline, StatusBadge } from '@/components/OrderParts';
import { PageHeader } from '@/components/PageHeader';
import { Button, ConfirmDialog, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { useToast } from '@/context/ToastContext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { isCode, messageFor } from '@/lib/errors';
import type { Order, Reorder } from '@/lib/types';
import { VerifyNotice } from './Orders';

export default function OrderDetail() {
  const { id = '' } = useParams();
  const toast = useToast();
  const cart = useCart();
  const q = useQuery((signal) => api.get<Order>(`/api/orders/me/${encodeURIComponent(id)}`, { signal }), [id]);
  const [override, setOverride] = useState<Order>();
  const order = override ?? q.data;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<'cancel' | 'reorder' | null>(null);
  usePageMeta({ title: order ? `Order ${order.orderNumber}` : 'Order', noindex: true });

  const cancel = async () => {
    setBusy('cancel');
    try { setOverride(await api.post<Order>(`/api/orders/me/${encodeURIComponent(id)}/cancel`, {})); toast.success('Your order has been cancelled.'); }
    catch (e) { toast.error(messageFor(e)); if (isCode(e, 'ORDER_NOT_CANCELLABLE')) q.refetch(); }
    finally { setBusy(null); setConfirm(false); }
  };
  const reorder = async () => {
    setBusy('reorder');
    try {
      const r = await api.post<Reorder>(`/api/orders/me/${encodeURIComponent(id)}/reorder`);
      if (r.lines.length) { cart.addLines(r.lines); cart.setOpen(true); }
      if (r.skipped.length) toast.info(`${r.skipped.map((x) => x.name).join(', ')} ${r.skipped.length === 1 ? 'is' : 'are'} no longer available, so we left ${r.skipped.length === 1 ? 'it' : 'them'} out.`);
      else if (r.lines.length === 0) toast.error('None of the dishes in this order are available right now.');
    } catch (e) { toast.error(messageFor(e)); } finally { setBusy(null); }
  };

  if (isCode(q.error, 'EMAIL_NOT_VERIFIED')) return <div className="container-page py-16"><VerifyNotice /></div>;
  if (isCode(q.error, 'NOT_FOUND')) return <div className="container-page py-16"><EmptyState title="We could not find that order" action={<Link to="/orders" className="font-medium underline">Back to my orders</Link>} /></div>;
  if (q.error && !order) return <div className="container-page py-16"><ErrorState message={messageFor(q.error)} onRetry={q.refetch} /></div>;
  if (!order) return <div className="container-page space-y-4 py-16" aria-busy="true"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-64" /></div>;

  return (
    <>
      <PageHeader title={`Order ${order.orderNumber}`} crumbs={[{ label: 'My orders', to: '/orders' }, { label: order.orderNumber }]}><StatusBadge status={order.status} /></PageHeader>
      <div className="container-page space-y-12 py-10">
        <section aria-labelledby="status-title" className="space-y-6">
          <h2 id="status-title" className="label-mono font-sans text-text-muted">Status</h2>
          <OrderTimeline order={order} layout="rail" />
          {order.status === 'pending' && <Button variant="danger" onClick={() => setConfirm(true)}>Cancel order</Button>}
        </section>
        <div className="max-w-2xl"><OrderSummary order={order}><Button variant="secondary" onClick={() => void reorder()} loading={busy === 'reorder'} loadingLabel="Adding">Order again</Button></OrderSummary></div>
      </div>
      <ConfirmDialog open={confirm} title="Cancel this order?" message="We will release your pickup time or delivery slot. This cannot be undone." confirmLabel="Yes, cancel order" cancelLabel="Keep my order" loading={busy === 'cancel'} onConfirm={() => void cancel()} onCancel={() => setConfirm(false)} />
    </>
  );
}
