import { Link } from 'react-router';
import { Button, buttonClasses, CartIcon, Drawer, EmptyState, ErrorState, IconButton, QuantityStepper, Skeleton, TrashIcon } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { messageFor } from '@/lib/errors';
import { cx, money } from '@/lib/format';

const printedAt = (locale: string) => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date());
import type { QuoteLine } from '@/lib/types';
import { useCart, useQuote } from './CartContext';

export const STALE_COPY: Record<string, string> = {
  unknown: 'No longer on our menu',
  deleted: 'No longer on our menu',
  unavailable: 'Unavailable right now',
};

/** Receipt-style totals: mono figures, leader dots, a double rule above the total. */
export function TotalsList({ quote, locale, className }: { quote: { currency: string; subtotalCents: number; deliveryFeeCents: number; taxCents: number; totalCents: number; zoneName?: string | null }; locale?: string; className?: string }) {
  const row = 'flex gap-2';
  const lead = <span aria-hidden="true" className="leader" />;
  return (
    <dl className={className ?? 'space-y-1.5 font-mono text-sm'}>
      <div className={row}><dt className="text-text-muted">Subtotal</dt>{lead}<dd className="tabular">{money(quote.subtotalCents, quote.currency, locale)}</dd></div>
      {quote.deliveryFeeCents > 0 && <div className={row}><dt className="text-text-muted">Delivery{quote.zoneName ? ` (${quote.zoneName})` : ''}</dt>{lead}<dd className="tabular">{money(quote.deliveryFeeCents, quote.currency, locale)}</dd></div>}
      {quote.taxCents > 0 && <div className={row}><dt className="text-text-muted">Tax</dt>{lead}<dd className="tabular">{money(quote.taxCents, quote.currency, locale)}</dd></div>}
      <div className={`${row} mt-2 border-t-[3px] border-double border-text pt-2 text-base font-semibold uppercase`}><dt>Total</dt>{lead}<dd className="tabular">{money(quote.totalCents, quote.currency, locale)}</dd></div>
    </dl>
  );
}

export function CartLineRow({ line, qty, locale, currency, onQty, onRemove }: { line: QuoteLine; qty: number; locale: string; currency: string; onQty: (n: number) => void; onRemove: () => void }) {
  const stale = line.status !== 'ok';
  const name = line.name ?? 'Unknown dish';
  return (
    // A ticket line: "2 × Name ....... price". New lines drop in from the printer (opacity/transform only).
    <li className="py-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2">
      <div className="flex gap-2 font-mono text-sm [align-items:last_baseline]">
        <span aria-hidden="true" className="tabular text-text-muted">{qty}×</span>
        <p className={stale ? 'font-medium line-through decoration-error' : 'font-medium'}>{name}</p>
        <span aria-hidden="true" className="leader" />
        {!stale && <span className="tabular font-semibold">{money(line.lineTotalCents ?? 0, currency, locale)}</span>}
      </div>
      {stale ? (
        <div className="mt-1 flex items-center justify-between gap-2">
          <p role="alert" className="text-sm font-medium text-error-ink">{STALE_COPY[line.status]}. Please remove it to continue.</p>
          <IconButton label={`Remove ${name} from cart`} size="sm" onClick={onRemove}><TrashIcon size={16} /></IconButton>
        </div>
      ) : (
        <div className="mt-2 flex items-center justify-between gap-3">
          <QuantityStepper label={`${name} quantity`} value={qty} onChange={onQty} />
          <IconButton label={`Remove ${name} from cart`} size="sm" onClick={onRemove}><TrashIcon size={16} /></IconButton>
        </div>
      )}
    </li>
  );
}

export function CartDrawer() {
  const cart = useCart();
  const s = useSettings();
  const { quote, loading, error, refresh } = useQuote(cart.lines, { fulfillment: 'pickup', enabled: cart.open, trigger: cart.open });
  const staleLines = quote?.lines.filter((l) => l.status !== 'ok') ?? [];
  const blocked = !s.ordersOpen || cart.lines.length === 0 || !quote || quote.hasProblems;

  return (
    // The drawer is the kitchen pass (chalkboard); the cart is a paper ticket that feeds out of the slot at the top.
    <Drawer open={cart.open} onClose={() => cart.setOpen(false)} title="Your cart" className="scheme-ink"
      footer={cart.lines.length > 0 ? (
        <div className="space-y-3">
          {quote && <p className="flex items-baseline justify-between font-mono text-sm uppercase tracking-[0.08em]"><span className="text-text-muted">Total</span><span className="tabular text-xl font-semibold">{money(quote.totalCents, quote.currency, s.locale)}</span></p>}
          {loading && !quote && <Skeleton className="h-8 w-full" />}
          {quote && !quote.minimum.met && <p className="text-sm text-warning">Minimum order is {money(quote.minimum.requiredCents, quote.currency, s.locale)} for pickup.</p>}
          {!s.ordersOpen && <p role="status" className="text-sm font-medium text-warning">{s.closedMessage || 'We are not taking orders right now.'}</p>}
          {staleLines.length > 0 && <Button variant="secondary" fullWidth onClick={() => cart.replace(cart.lines.filter((l) => !staleLines.some((x) => x.dishId === l.dishId)), { undoable: true })}>Remove unavailable items</Button>}
          <Link to="/order" onClick={() => cart.setOpen(false)} aria-disabled={blocked || undefined} tabIndex={blocked ? -1 : undefined}
            className={cx(buttonClasses('primary', 'lg', true), 'no-underline hover:no-underline', blocked && 'pointer-events-none opacity-50')}>
            Checkout
          </Link>
        </div>
      ) : undefined}>
      <div className="-mx-1 overflow-hidden pb-1">
      <div className="ticket ticket-edge-b scheme-paper px-5 pt-5 motion-safe:animate-print">
        <div className="label-mono flex justify-between gap-2 text-text-muted"><span>Order ticket</span><span className="tabular">{printedAt(s.locale)}</span></div>
        <p className="mt-1 font-display text-3xl leading-tight">{s.businessName}</p>
        <hr className="perforation my-4" />
      {cart.lines.length === 0 ? (
        <EmptyState icon={<CartIcon size={32} />} title="Your cart is empty" description="Add a few dishes and they will appear here." className="border-0 px-0 py-6" action={<Link to="/menu" onClick={() => cart.setOpen(false)} className={cx(buttonClasses('secondary'), 'no-underline hover:no-underline')}>Browse the menu</Link>} />
      ) : error && !quote ? (
        <ErrorState message={messageFor(error)} onRetry={refresh} />
      ) : !quote ? (
        <ul aria-label="Loading cart" className="divide-y divide-dashed divide-border">{cart.lines.map((l) => <li key={l.dishId} className="space-y-2 py-3"><Skeleton className="h-4 w-full" /><Skeleton className="h-11 w-32" /></li>)}</ul>
      ) : (
        <>
          <ul aria-label="Items in your cart" className="divide-y divide-dashed divide-border">
            {quote.lines.map((l) => (
              <CartLineRow key={l.dishId} line={l} qty={cart.lines.find((x) => x.dishId === l.dishId)?.quantity ?? l.quantity} locale={s.locale} currency={quote.currency}
                onQty={(n) => cart.setQuantity(l.dishId, n)} onRemove={() => cart.remove(l.dishId)} />
            ))}
          </ul>
          <hr className="perforation my-4" />
          <TotalsList quote={quote} locale={s.locale} />
        </>
      )}
      </div>
      </div>
    </Drawer>
  );
}
