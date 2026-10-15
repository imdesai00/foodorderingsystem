import { Link } from 'react-router';
import { Button, CartIcon, Drawer, EmptyState, ErrorState, IconButton, ImageWithPlaceholder, QuantityStepper, Skeleton, TrashIcon } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { messageFor } from '@/lib/errors';
import { money } from '@/lib/format';
import type { QuoteLine } from '@/lib/types';
import { useCart, useQuote } from './CartContext';

export const STALE_COPY: Record<string, string> = {
  unknown: 'No longer on our menu',
  deleted: 'No longer on our menu',
  unavailable: 'Unavailable right now',
};

export function TotalsList({ quote, locale, className }: { quote: { currency: string; subtotalCents: number; deliveryFeeCents: number; taxCents: number; totalCents: number; zoneName?: string | null }; locale?: string; className?: string }) {
  const row = 'flex justify-between gap-4';
  return (
    <dl className={className ?? 'space-y-1.5 text-sm'}>
      <div className={row}><dt className="text-text-muted">Subtotal</dt><dd>{money(quote.subtotalCents, quote.currency, locale)}</dd></div>
      {quote.deliveryFeeCents > 0 && <div className={row}><dt className="text-text-muted">Delivery{quote.zoneName ? ` (${quote.zoneName})` : ''}</dt><dd>{money(quote.deliveryFeeCents, quote.currency, locale)}</dd></div>}
      {quote.taxCents > 0 && <div className={row}><dt className="text-text-muted">Tax</dt><dd>{money(quote.taxCents, quote.currency, locale)}</dd></div>}
      <div className={`${row} border-t border-border pt-2 text-base font-semibold`}><dt>Total</dt><dd>{money(quote.totalCents, quote.currency, locale)}</dd></div>
    </dl>
  );
}

export function CartLineRow({ line, qty, locale, currency, onQty, onRemove }: { line: QuoteLine; qty: number; locale: string; currency: string; onQty: (n: number) => void; onRemove: () => void }) {
  const stale = line.status !== 'ok';
  const name = line.name ?? 'Unknown dish';
  return (
    <li className="flex gap-3 py-4">
      <ImageWithPlaceholder media={line.image} alt="" sizes="64px" className="h-16 w-16 shrink-0 rounded" fallback={<CartIcon size={20} />} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="font-medium">{name}</p>
          <IconButton label={`Remove ${name} from cart`} size="sm" onClick={onRemove}><TrashIcon size={16} /></IconButton>
        </div>
        {stale ? (
          <p role="alert" className="mt-1 text-sm font-medium text-error">{STALE_COPY[line.status]}. Please remove it to continue.</p>
        ) : (
          <div className="mt-2 flex items-center justify-between gap-3">
            <QuantityStepper label={`${name} quantity`} value={qty} onChange={onQty} />
            <span className="font-semibold tabular-nums">{money(line.lineTotalCents ?? 0, currency, locale)}</span>
          </div>
        )}
      </div>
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
    <Drawer open={cart.open} onClose={() => cart.setOpen(false)} title="Your cart"
      footer={cart.lines.length > 0 ? (
        <div className="space-y-3">
          {quote && <TotalsList quote={quote} locale={s.locale} />}
          {loading && !quote && <Skeleton className="h-16 w-full" />}
          {quote && !quote.minimum.met && <p className="text-sm text-warning">Minimum order is {money(quote.minimum.requiredCents, quote.currency, s.locale)} for pickup.</p>}
          {!s.ordersOpen && <p role="status" className="text-sm font-medium text-warning">{s.closedMessage || 'We are not taking orders right now.'}</p>}
          {staleLines.length > 0 && <Button variant="secondary" fullWidth onClick={() => cart.replace(cart.lines.filter((l) => !staleLines.some((x) => x.dishId === l.dishId)), { undoable: true })}>Remove unavailable items</Button>}
          <Link to="/order" onClick={() => cart.setOpen(false)} aria-disabled={blocked || undefined} tabIndex={blocked ? -1 : undefined}
            className={`inline-flex min-h-touch w-full items-center justify-center rounded-full bg-primary px-5 font-medium text-primary-foreground no-underline hover:bg-primary-hover hover:no-underline ${blocked ? 'pointer-events-none opacity-50' : ''}`}>
            Checkout
          </Link>
        </div>
      ) : undefined}>
      {cart.lines.length === 0 ? (
        <EmptyState icon={<CartIcon size={32} />} title="Your cart is empty" description="Add a few dishes and they will appear here." action={<Link to="/menu" onClick={() => cart.setOpen(false)} className="inline-flex min-h-touch items-center rounded-full border border-border-strong px-5 font-medium text-text no-underline hover:bg-surface hover:no-underline">Browse the menu</Link>} />
      ) : error && !quote ? (
        <ErrorState message={messageFor(error)} onRetry={refresh} />
      ) : !quote ? (
        <ul aria-label="Loading cart" className="divide-y divide-border">{cart.lines.map((l) => <li key={l.dishId} className="flex gap-3 py-4"><Skeleton className="h-16 w-16 rounded" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-9 w-32" /></div></li>)}</ul>
      ) : (
        <ul aria-label="Items in your cart" className="divide-y divide-border">
          {quote.lines.map((l) => (
            <CartLineRow key={l.dishId} line={l} qty={cart.lines.find((x) => x.dishId === l.dishId)?.quantity ?? l.quantity} locale={s.locale} currency={quote.currency}
              onQty={(n) => cart.setQuantity(l.dishId, n)} onRemove={() => cart.remove(l.dishId)} />
          ))}
        </ul>
      )}
    </Drawer>
  );
}
