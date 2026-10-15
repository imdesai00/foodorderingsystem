import { createPortal } from 'react-dom';
import { Button, Modal, PrintIcon } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { formatDate, formatDateTime, formatTime } from '@/lib/format';
import type { AdminOrder } from './logic';

/** Only the ticket prints: everything else on the page is hidden by this scoped rule. */
const PRINT_CSS = `
.kitchen-ticket-print { display: none; }
@media print {
  body > *:not(.kitchen-ticket-print) { display: none !important; }
  .kitchen-ticket-print { display: block !important; color: black; background: transparent; }
  .kitchen-ticket-print * { color: black !important; background: transparent !important; }
}`;

function Ticket({ order }: { order: AdminOrder }) {
  const s = useSettings();
  return (
    <article aria-label={`Kitchen ticket for order ${order.orderNumber}`} className="space-y-3">
      <header className="border-b border-dashed pb-2">
        <p className="text-sm">{s.businessName}</p>
        <h3 className="text-2xl font-semibold">{order.orderNumber}</h3>
        <p className="text-lg font-medium">{order.fulfillment === 'pickup' ? 'PICKUP' : 'DELIVERY'}
          {order.pickupSlot ? ` · ${formatDate(order.pickupSlot.date, s.locale)} ${formatTime(order.pickupSlot.start, s.locale)}` : ''}</p>
        <p className="text-sm">Placed {formatDateTime(order.createdAt, s.locale)}</p>
      </header>
      <ul className="space-y-1 text-xl">
        {order.items.map((i) => <li key={i.dishId} className="flex gap-3"><span className="w-10 shrink-0 text-right font-semibold">{i.quantity}×</span><span>{i.name}</span></li>)}
      </ul>
      <dl className="space-y-1 border-t border-dashed pt-2 text-base">
        <div><dt className="inline font-medium">Customer: </dt><dd className="inline">{order.customerName} · {order.customerPhone}</dd></div>
        {order.deliveryAddress && <div><dt className="inline font-medium">Address: </dt><dd className="inline">{[order.deliveryAddress.line1, order.deliveryAddress.line2, order.deliveryAddress.city, order.deliveryAddress.postalCode].filter(Boolean).join(', ')}</dd></div>}
        {order.addressNotes && <div><dt className="inline font-medium">Customer notes: </dt><dd className="inline whitespace-pre-wrap">{order.addressNotes}</dd></div>}
        {order.internalNotes && <div><dt className="inline font-medium">Internal notes: </dt><dd className="inline whitespace-pre-wrap">{order.internalNotes}</dd></div>}
      </dl>
    </article>
  );
}

/** Preview dialog plus a print-only copy of the ticket mounted on <body>, so printing shows the ticket and nothing else. */
export function KitchenTicketDialog({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  return (
    <>
      <Modal open onClose={onClose} title={`Kitchen ticket ${order.orderNumber}`} size="sm"
        footer={<div className="flex justify-end gap-3"><Button variant="secondary" onClick={onClose}>Close</Button><Button leadingIcon={<PrintIcon size={18} />} onClick={() => window.print()}>Print ticket</Button></div>}>
        <Ticket order={order} />
      </Modal>
      {createPortal(<div className="kitchen-ticket-print" aria-hidden="true" data-testid="kitchen-ticket-print"><style>{PRINT_CSS}</style><Ticket order={order} /></div>, document.body)}
    </>
  );
}
