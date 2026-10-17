import { DndContext, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { CATERING_STATUSES } from '@gl/shared';
import { Badge, Card, GripIcon, Select } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { cx, formatDate, money } from '@/lib/format';
import { isCateringStatus, STATUS_LABEL, STATUS_OPTIONS, type BoardColumn, type CateringRequest, type CateringStatus } from './logic';

function RequestCard({ item, onOpen, onMove }: { item: CateringRequest; onOpen: () => void; onMove: (s: CateringStatus) => void }) {
  const s = useSettings();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } = useDraggable({ id: item.id, data: { status: item.status } });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;
  return (
    <li ref={setNodeRef} style={style} className={cx('list-none', isDragging && 'relative z-20 opacity-80')}>
      <Card className="space-y-2 p-3">
        <div className="flex items-start gap-2">
          <button ref={setActivatorNodeRef} type="button" className="-ml-1 mt-0.5 grid h-8 w-8 shrink-0 cursor-grab place-items-center rounded text-text-muted hover:bg-surface" aria-label={`Drag ${item.name}'s request to another column`} {...attributes} {...listeners}>
            <GripIcon size={16} />
          </button>
          <button type="button" onClick={onOpen} className="min-h-touch min-w-0 flex-1 text-left">
            <span className="block truncate font-medium">{item.name}</span>
            <span className="block text-sm text-text-muted">{formatDate(item.eventDate, s.locale)} &middot; {item.guests} guests</span>
            {item.quotedAmountCents !== undefined && <span className="block text-sm">Quoted {money(item.quotedAmountCents, s.currency, s.locale)}</span>}
          </button>
        </div>
        <label className="block text-sm">
          <span className="sr-only">Move {item.name} to</span>
          <Select value={item.status} onChange={(e) => { if (isCateringStatus(e.target.value)) onMove(e.target.value); }} options={STATUS_OPTIONS} aria-label={`Move ${item.name} to`} />
        </label>
      </Card>
    </li>
  );
}

function Column({ column, onOpen, onMove }: { column: BoardColumn; onOpen: (id: string) => void; onMove: (item: CateringRequest, s: CateringStatus) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.status });
  const label = STATUS_LABEL[column.status];
  return (
    <section aria-label={`${label} requests`} className={cx('flex w-72 shrink-0 flex-col rounded-lg border border-border bg-surface p-3', isOver && 'border-primary')}>
      <h3 className="mb-3 flex items-center justify-between text-base">{label}<Badge>{column.items.length}{column.hidden > 0 ? `+` : ''}</Badge></h3>
      <ul ref={setNodeRef} className="min-h-24 flex-1 space-y-2 p-0">
        {column.items.map((i) => <RequestCard key={i.id} item={i} onOpen={() => onOpen(i.id)} onMove={(st) => onMove(i, st)} />)}
        {column.items.length === 0 && <li className="list-none text-sm text-text-muted">No requests</li>}
      </ul>
      {column.hidden > 0 && <p className="mt-2 text-sm text-text-muted">{column.hidden} more not shown. Use the list view to see them all.</p>}
    </section>
  );
}

/** Statuses allow any transition (PATCH accepts every status), so cards can be dropped on any column. Each card also has a Select as the keyboard/touch path. */
export function Board({ columns, onOpen, onMove }: { columns: BoardColumn[]; onOpen: (id: string) => void; onMove: (item: CateringRequest, s: CateringStatus) => void }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));
  const onDragEnd = (e: DragEndEvent) => {
    const to = e.over?.id;
    if (typeof to !== 'string' || !(CATERING_STATUSES as readonly string[]).includes(to)) return;
    const item = columns.flatMap((c) => c.items).find((i) => i.id === e.active.id);
    if (item && item.status !== to) onMove(item, to as CateringStatus);
  };
  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="relative flex gap-4 overflow-x-auto pb-3" role="group" aria-label="Catering board">
        {columns.map((c) => <Column key={c.status} column={c} onOpen={onOpen} onMove={onMove} />)}
      </div>
    </DndContext>
  );
}
