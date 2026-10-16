import { useState, type ReactNode } from 'react';
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCorners, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { ORDER_STATUSES, type OrderStatus } from '@gl/shared';
import { Button, ErrorState, GripIcon, Skeleton } from '@/components/ui';
import { useToast } from '@/context/ToastContext';
import { useSettings } from '@/context/SettingsContext';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { cx, formatTime, money } from '@/lib/format';
import type { Page } from '@/lib/types';
import { age } from '@/admin/components';
import { usePolledQuery } from '@/admin/hooks';
import { useAdmin } from '@/admin/AdminContext';
import { CancelDialog } from './parts';
import { patchStatus } from './OrderDrawer';
import { BOARD_COLUMN_LIMIT, buildFilterQuery, isUnseen, itemsSummary, resolveMove, STATUS_TITLE, STATUS_WORD, type AdminOrder, type OrderFilters } from './logic';

type Columns = Record<OrderStatus, Page<AdminOrder>>;

/** One request per status column, so completed/cancelled history never crowds out the live columns. */
async function fetchColumns(filters: OrderFilters, signal: AbortSignal): Promise<Columns> {
  const pages = await Promise.all(ORDER_STATUSES.map((status) =>
    api.get<Page<AdminOrder>>('/api/admin/orders', { query: { ...buildFilterQuery(filters, { withStatus: false }), status, page: 1, limit: BOARD_COLUMN_LIMIT }, signal })));
  return Object.fromEntries(ORDER_STATUSES.map((s, i) => [s, pages[i]!])) as Columns;
}

interface Override { order: AdminOrder; pending: boolean }

/** Places each order in its column, applying optimistic overrides on top of the server data. */
export function placeOrders(data: Columns | undefined, overrides: Readonly<Record<string, Override>>): Record<OrderStatus, AdminOrder[]> {
  const out = Object.fromEntries(ORDER_STATUSES.map((s) => [s, [] as AdminOrder[]])) as Record<OrderStatus, AdminOrder[]>;
  if (!data) return out;
  const seen = new Set<string>();
  for (const status of ORDER_STATUSES) {
    for (const o of data[status].items) {
      if (seen.has(o.id)) continue;
      seen.add(o.id);
      const eff = overrides[o.id]?.order ?? o;
      out[eff.status].push(eff);
    }
  }
  return out;
}

export function Board({ filters, version, onOpen, onChanged }: { filters: OrderFilters; /** Bumped by the parent when something outside the board changed an order. */ version: number; onOpen: (id: string) => void; onChanged: () => void }) {
  const toast = useToast();
  const { unseenSince } = useAdmin();
  const q = usePolledQuery((signal) => fetchColumns(filters, signal), [JSON.stringify(buildFilterQuery(filters, { withStatus: false })), version]);
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const [seenData, setSeenData] = useState(q.data);
  // Fresh server data supersedes finished moves; moves still in flight keep their optimistic position.
  if (q.data !== seenData) {
    setSeenData(q.data);
    setOverrides((o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v.pending)));
  }
  const [dragging, setDragging] = useState<AdminOrder | null>(null);
  const [cancelling, setCancelling] = useState<AdminOrder | null>(null);
  const columns = placeOrders(q.data, overrides);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  const move = async (order: AdminOrder, to: OrderStatus, cancelReason?: string) => {
    setOverrides((o) => ({ ...o, [order.id]: { order: { ...order, status: to }, pending: true } }));
    try {
      const updated = await patchStatus(order.id, to, cancelReason);
      setOverrides((o) => ({ ...o, [order.id]: { order: updated, pending: false } }));
      toast.success(`Order ${order.orderNumber} moved to ${STATUS_WORD[to]}.`);
      onChanged();
      q.refetch();
    } catch (e) {
      setOverrides((o) => { const { [order.id]: _gone, ...rest } = o; void _gone; return rest; });
      toast.error(`Could not move order ${order.orderNumber}: ${messageFor(e)}`);
      throw new Error(messageFor(e), { cause: e });
    }
  };

  const drop = (order: AdminOrder, to: OrderStatus) => {
    const r = resolveMove(order.status, to);
    if (r.kind === 'invalid') { toast.error(r.message); return; }
    if (r.kind === 'cancel') { setCancelling(order); return; }
    if (r.kind === 'move') void move(order, r.to).catch(() => undefined);
  };

  const onDragStart = (e: DragStartEvent) => setDragging(findOrder(columns, String(e.active.id)) ?? null);
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const order = findOrder(columns, String(e.active.id));
    const to = e.over?.id;
    if (order && typeof to === 'string' && (ORDER_STATUSES as readonly string[]).includes(to)) drop(order, to as OrderStatus);
  };

  if (q.error && !q.data) return <ErrorState message={messageFor(q.error)} onRetry={q.refetch} />;
  return (
    <div>
      <p className="mb-3 text-sm text-text-muted" id="board-help">Drag an order to the next column, or focus its handle, press Space, move with the arrow keys and press Space again to drop. Only valid steps are accepted.</p>
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}
        accessibility={{ screenReaderInstructions: { draggable: 'Press Space to pick up this order. Use the arrow keys to move it to another column, Space to drop, Escape to cancel.' } }}>
        <div className="relative grid gap-4 overflow-x-auto pb-2 md:grid-cols-5" aria-busy={q.loading || undefined}>
          {ORDER_STATUSES.map((status) => (
            <Column key={status} status={status} orders={columns[status]} total={q.data?.[status].total} loading={q.loading}>
              {columns[status].map((o) => <Card key={o.id} order={o} unseen={isUnseen(o.createdAt, unseenSince)} onOpen={onOpen} onMove={drop} />)}
            </Column>
          ))}
        </div>
        <DragOverlay>{dragging && <CardBody order={dragging} unseen={false} />}</DragOverlay>
      </DndContext>
      {cancelling && (
        <CancelDialog subject={`order ${cancelling.orderNumber}`} onClose={() => setCancelling(null)}
          onConfirm={async (reason) => { await move(cancelling, 'cancelled', reason); setCancelling(null); }} />
      )}
    </div>
  );
}

const findOrder = (cols: Record<OrderStatus, AdminOrder[]>, id: string): AdminOrder | undefined => ORDER_STATUSES.flatMap((s) => cols[s]).find((o) => o.id === id);

function Column({ status, orders, total, loading, children }: { status: OrderStatus; orders: AdminOrder[]; total: number | undefined; loading: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const more = total !== undefined && total > orders.length && orders.length >= BOARD_COLUMN_LIMIT;
  return (
    <section ref={setNodeRef} aria-labelledby={`col-${status}`} className={cx('min-w-56 border-t-4 border-text px-1 pt-3 transition-colors', isOver ? 'bg-accent/15' : '')}>
      <h3 id={`col-${status}`} className="label-mono mb-3 flex items-center justify-between font-sans text-text">
        {STATUS_TITLE[status]}
        <span className="rounded-sm bg-text px-2 py-0.5 font-mono text-xs text-background" aria-label={`${total ?? orders.length} orders`}>{total ?? orders.length}</span>
      </h3>
      <div className="min-h-16 space-y-2">
        {loading && orders.length === 0 ? <Skeleton className="h-20 w-full" /> : children}
        {!loading && orders.length === 0 && <p className="py-4 text-center text-sm text-text-muted">No orders</p>}
        {more && <p className="text-center text-sm text-text-muted">Showing the latest {orders.length} of {total}. Use the list view with filters for the rest.</p>}
      </div>
    </section>
  );
}

function CardBody({ order, unseen }: { order: AdminOrder; unseen: boolean }) {
  const s = useSettings();
  return (
    // A kitchen ticket on the rail: paper, torn bottom edge, mono order number; new orders carry a yellow tab
    <div className="ticket-lift"><div className={cx('ticket ticket-edge-b scheme-paper border-t-4 px-3 pt-3 [--tooth:10px]', unseen ? 'border-accent' : 'border-transparent')}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono font-semibold">{order.orderNumber}{unseen && <span className="sr-only"> New</span>}</span>
        <span className="text-sm text-text-muted">{age(order.createdAt)}</span>
      </div>
      <p className="truncate text-sm">{order.customerName}</p>
      <p className="truncate text-sm text-text-muted">{itemsSummary(order.items, 1)}</p>
      <p className="mt-1 flex justify-between text-sm"><span className="text-text-muted">{order.fulfillment}{order.pickupSlot ? ` ${formatTime(order.pickupSlot.start, s.locale)}` : ''}</span><span className="tabular-nums font-medium">{money(order.totalCents, order.currency, s.locale)}</span></p>
    </div></div>
  );
}

function Card({ order, unseen, onOpen, onMove }: { order: AdminOrder; unseen: boolean; onOpen: (id: string) => void; onMove: (o: AdminOrder, to: OrderStatus) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: order.id });
  const forward = ORDER_STATUSES.find((st) => resolveMove(order.status, st).kind === 'move');
  return (
    <div ref={setNodeRef} className={cx('relative', isDragging && 'opacity-40')}>
      <CardBody order={order} unseen={unseen} />
      <div className="mt-1 flex items-center gap-1">
        <button type="button" {...attributes} {...listeners} aria-label={`Drag order ${order.orderNumber}`}
          className="inline-flex h-11 w-11 touch-none items-center justify-center rounded-full text-text-muted hover:bg-surface-raised"><GripIcon size={18} /></button>
        <Button size="sm" variant="ghost" aria-label={`Open order ${order.orderNumber}`} onClick={() => onOpen(order.id)}>Open</Button>
        {forward && <Button size="sm" variant="ghost" aria-label={`Move order ${order.orderNumber} to ${STATUS_WORD[forward]}`} onClick={() => onMove(order, forward)}>To {STATUS_WORD[forward]}</Button>}
      </div>
    </div>
  );
}
