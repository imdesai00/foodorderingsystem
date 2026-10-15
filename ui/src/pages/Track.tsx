import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { OrderSummary, OrderTimeline, StatusBadge } from '@/components/OrderParts';
import { PageHeader } from '@/components/PageHeader';
import { Button, ConfirmDialog, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { useToast } from '@/context/ToastContext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { isCode, messageFor } from '@/lib/errors';
import type { Order } from '@/lib/types';

export default function Track() {
  const { orderNumber = '' } = useParams();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  usePageMeta({ title: `Track order ${orderNumber}`, noindex: true });
  const toast = useToast();
  const q = useQuery((signal) => api.get<Order>(`/api/orders/track/${encodeURIComponent(orderNumber)}`, { signal, query: { token } }), [orderNumber, token], { enabled: !!token });
  const [cancelled, setCancelled] = useState<Order>();
  const order = cancelled ?? q.data;
  const [confirm, setConfirm] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Poll every 30 s while the tab is visible and the order can still change.
  useEffect(() => {
    if (!order || order.status === 'completed' || order.status === 'cancelled') return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') q.refetch(); }, 30_000);
    return () => clearInterval(t);
  }, [order, q]);

  const cancel = async () => {
    setCancelling(true);
    try { setCancelled(await api.post<Order>(`/api/orders/track/${encodeURIComponent(orderNumber)}/cancel`, { token })); toast.success('Your order has been cancelled.'); setConfirm(false); }
    catch (e) { toast.error(messageFor(e)); setConfirm(false); if (isCode(e, 'ORDER_NOT_CANCELLABLE')) q.refetch(); }
    finally { setCancelling(false); }
  };

  const notFound = !token || isCode(q.error, 'NOT_FOUND') || isCode(q.error, 'VALIDATION_ERROR'); // a mangled token is just a wrong link
  return (
    <>
      <PageHeader title="Track your order" subtitle={orderNumber}>{order && <StatusBadge status={order.status} />}</PageHeader>
      <div className="container-page py-10">
        {notFound ? <EmptyState title="We could not find that order" description="Check that you opened the full tracking link from your confirmation email." action={<Link to="/contact" className="font-medium">Contact us</Link>} />
          : q.error && !order ? <ErrorState message={messageFor(q.error)} onRetry={q.refetch} />
          : !order ? <div className="space-y-4" aria-busy="true"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-64" /></div>
          : (
            <div className="grid gap-10 lg:grid-cols-[22rem_1fr]">
              <div className="space-y-5 rounded-lg border border-border bg-surface-raised p-5 lg:self-start">
                <h2 className="text-xl">Status</h2>
                <OrderTimeline order={order} />
                {order.status === 'pending' && <><Button variant="danger" onClick={() => setConfirm(true)}>Cancel this order</Button><p className="text-sm text-text-muted">You can cancel until we confirm your order.</p></>}
                {order.status !== 'pending' && order.status !== 'cancelled' && order.status !== 'completed' && <p className="text-sm text-text-muted">Need to change something? Please call us.</p>}
              </div>
              <OrderSummary order={order} />
            </div>
          )}
      </div>
      <ConfirmDialog open={confirm} title="Cancel this order?" message="We will release your pickup time or delivery slot. This cannot be undone." confirmLabel="Yes, cancel order" cancelLabel="Keep my order" loading={cancelling} onConfirm={() => void cancel()} onCancel={() => setConfirm(false)} />
    </>
  );
}
