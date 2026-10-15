import { useEffect } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { useAuth } from '@/auth/AuthContext';
import { useCart } from '@/cart/CartContext';
import { OrderSummary, OrderTimeline, StatusBadge } from '@/components/OrderParts';
import { PageHeader } from '@/components/PageHeader';
import { Button, CheckIcon, EmptyState, Skeleton } from '@/components/ui';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { recallOrder } from '@/lib/lastOrder';
import type { Order } from '@/lib/types';

export default function Confirmation() {
  const { orderNumber = '' } = useParams();
  const state = (useLocation().state ?? {}) as { order?: Order; token?: string };
  const placed = recallOrder(orderNumber);
  const token = state.token ?? placed?.token;
  const { user } = useAuth();
  const cart = useCart();
  usePageMeta({ title: `Order ${orderNumber}`, noindex: true });

  // Show what we already know instantly, then refresh the live status (guests via their token, members via their account).
  const live = useQuery((signal) => token
    ? api.get<Order>(`/api/orders/track/${encodeURIComponent(orderNumber)}`, { signal, query: { token } })
    : api.get<Order>(`/api/orders/me/${placed?.id}`, { signal }), [orderNumber, token], { enabled: !!token || (!!user && !!placed?.id) });
  const order = live.data ?? (state.order?.orderNumber === orderNumber ? state.order : undefined);
  useEffect(() => { document.getElementById('main')?.focus({ preventScroll: true }); }, []);

  if (!order) {
    return live.loading ? <div className="container-page space-y-4 py-16"><Skeleton className="h-12 w-1/2" /><Skeleton className="h-64" /></div> : (
      <div className="container-page py-16"><EmptyState title="We cannot show that order from here" description="For your privacy, order details are only shown right after you place an order, or through your tracking link." action={<Link to={user ? '/orders' : '/menu'} className="font-medium">{user ? 'Go to my orders' : 'Browse the menu'}</Link>} /></div>
    );
  }
  const trackPath = token ? `/track/${order.orderNumber}?token=${token}` : user ? `/orders/${order.id}` : undefined;
  const again = () => { cart.addLines(order.items.map((i) => ({ dishId: i.dishId, quantity: i.quantity }))); cart.setOpen(true); };

  return (
    <>
      <PageHeader title="Thank you, your order is in!">
        <div className="flex flex-wrap items-center gap-3"><p className="text-lg">Order <strong className="font-display text-2xl" data-testid="order-number">{order.orderNumber}</strong></p><StatusBadge status={order.status} /></div>
        <p role="status" className="flex items-center gap-2 text-text-muted"><CheckIcon className="text-success" />We sent a confirmation to {order.customerEmail}.</p>
      </PageHeader>
      <div className="container-page grid gap-10 py-10 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-8">
          <section aria-labelledby="next-title"><h2 id="next-title" className="mb-4 text-2xl">What happens next</h2>
            <ol className="space-y-3 text-text-muted"><li>1. We review and confirm your order, and email you.</li><li>2. We cook it fresh{order.fulfillment === 'pickup' ? ' for your pickup time.' : ' and bring it to your door.'}</li><li>3. {order.fulfillment === 'pickup' ? 'Come and collect it. Just give your order number.' : 'We will deliver it to your address.'}</li></ol>
          </section>
          <section aria-labelledby="summary-title"><h2 id="summary-title" className="mb-4 text-2xl">Your order</h2><OrderSummary order={order} /></section>
        </div>
        <aside className="space-y-6">
          <div className="rounded-lg border border-border bg-surface-raised p-5"><h2 className="mb-4 text-xl">Status</h2><OrderTimeline order={order} /></div>
          <div className="flex flex-col gap-3">
            {trackPath && <Link to={trackPath} className="inline-flex min-h-touch items-center justify-center rounded-full bg-primary px-6 font-medium text-primary-foreground no-underline hover:bg-primary-hover hover:no-underline">Track this order</Link>}
            <Button variant="secondary" onClick={again}>Order again</Button>
            {token && <p className="text-sm text-text-muted">Keep your tracking link safe: anyone with it can see this order. We also emailed it to you.</p>}
          </div>
        </aside>
      </div>
    </>
  );
}
