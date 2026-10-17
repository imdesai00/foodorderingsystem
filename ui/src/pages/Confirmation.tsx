import { useEffect } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { useAuth } from '@/auth/AuthContext';
import { useCart } from '@/cart/CartContext';
import { OrderSummary, OrderTimeline, statusLabel } from '@/components/OrderParts';
import { PageHeader } from '@/components/PageHeader';
import { Button, buttonClasses, CheckIcon, EmptyState, Skeleton } from '@/components/ui';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { recallOrder } from '@/lib/lastOrder';
import { cx } from '@/lib/format';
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
      <div className="container-page py-16"><EmptyState title="We cannot show that order from here" description="For your privacy, order details are only shown right after you place an order, or through your tracking link." action={<Link to={user ? '/orders' : '/menu'} className="font-medium underline">{user ? 'Go to my orders' : 'Browse the menu'}</Link>} /></div>
    );
  }
  const trackPath = token ? `/track/${order.orderNumber}?token=${token}` : user ? `/orders/${order.id}` : undefined;
  const again = () => { cart.addLines(order.items.map((i) => ({ dishId: i.dishId, quantity: i.quantity }))); cart.setOpen(true); };

  return (
    <>
      <PageHeader title="Thank you, your order is in!">
        <div className="flex flex-wrap items-center gap-5"><p className="label-mono text-text-muted">Order no.<strong className="mt-1 block font-mono text-4xl font-semibold tracking-normal text-text" data-testid="order-number">{order.orderNumber}</strong></p><span className="stamp text-success-ink motion-safe:animate-stamp-in [--stamp-tilt:-6deg]">{statusLabel(order.status)}</span></div>
        <p role="status" className="flex items-center gap-2 text-text-muted"><CheckIcon className="text-success" />We sent a confirmation to {order.customerEmail}.</p>
      </PageHeader>
      <div className="container-page grid gap-12 py-10 lg:grid-cols-12">
        <div className="space-y-10 lg:col-span-7">
          <section aria-labelledby="status-title" className="space-y-6"><h2 id="status-title" className="label-mono font-sans text-text-muted">Status</h2><OrderTimeline order={order} layout="rail" /></section>
          <section aria-labelledby="next-title"><h2 id="next-title" className="mb-4 text-4xl">What happens next</h2>
            <ol className="space-y-3 text-text-muted"><li>1. We review and confirm your order, and email you.</li><li>2. We cook it fresh{order.fulfillment === 'pickup' ? ' for your pickup time.' : ' and bring it to your door.'}</li><li>3. {order.fulfillment === 'pickup' ? 'Come and collect it. Just give your order number.' : 'We will deliver it to your address.'}</li></ol>
          </section>
          <div className="flex flex-wrap gap-3">
            {trackPath && <Link to={trackPath} className={cx(buttonClasses('primary', 'lg'), 'no-underline hover:no-underline')}>Track this order</Link>}
            <Button variant="secondary" onClick={again}>Order again</Button>
          </div>
          {token && <p className="text-sm text-text-muted">Keep your tracking link safe: anyone with it can see this order. We also emailed it to you.</p>}
        </div>
        <section aria-labelledby="summary-title" className="lg:col-span-5"><h2 id="summary-title" className="label-mono mb-4 font-sans text-text-muted">Your order</h2><OrderSummary order={order} /></section>
      </div>
    </>
  );
}
