import { useState, type ComponentType, type ReactNode } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Badge, Button, ChevronDownIcon, ChevronUpIcon, ConfirmDialog, EditIcon, EmptyState, ErrorState, GripIcon, IconButton, PlusIcon, Skeleton, Switch, TrashIcon } from '@/components/ui';
import { messageFor } from '@/lib/errors';
import { cx } from '@/lib/format';
import { useManagedList, type ContentKind, type ListItem } from './useManagedList';

export interface FormProps<T> { item: T | null; onClose: () => void; onSaved: (item: T) => void }

interface RowProps<T extends ListItem> {
  item: T; index: number; count: number; name: string; noun: string; content: ReactNode; busy: boolean;
  onEdit: () => void; onDelete: () => void; onMove: (to: number) => void; onPublished: (v: boolean) => void;
}

function Row<T extends ListItem>({ item, index, count, name, noun, content, busy, onEdit, onDelete, onMove, onPublished }: RowProps<T>) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} data-testid="content-row"
      className={cx('flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface-raised p-3', isDragging && 'relative z-10 shadow-3')}>
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Drag to reorder ${name}`} className="inline-flex h-11 w-9 shrink-0 cursor-grab items-center justify-center rounded text-text-muted hover:bg-surface"><GripIcon size={18} /></button>
      <div className="min-w-0 flex-1">{content}</div>
      <div className="flex items-center gap-1">
        <Badge tone={item.published ? 'success' : 'neutral'}>{item.published ? 'Published' : 'Hidden'}</Badge>
        <Switch label={`Published: ${name}`} checked={item.published} disabled={busy} onCheckedChange={onPublished} className="mx-2" />
        <IconButton label={`Move ${name} up`} size="sm" disabled={index === 0} onClick={() => onMove(index - 1)}><ChevronUpIcon size={16} /></IconButton>
        <IconButton label={`Move ${name} down`} size="sm" disabled={index === count - 1} onClick={() => onMove(index + 1)}><ChevronDownIcon size={16} /></IconButton>
        <IconButton label={`Edit ${name}`} size="sm" onClick={onEdit}><EditIcon size={16} /></IconButton>
        <IconButton label={`Delete ${name}`} size="sm" onClick={onDelete}><TrashIcon size={16} /></IconButton>
      </div>
      <span className="sr-only">{noun} {index + 1} of {count}</span>
    </li>
  );
}

/** List + create/edit form + publish toggles + reorder (drag, keyboard, or move buttons) + delete confirm for one content collection. */
export function CollectionPanel<T extends ListItem>({ kind, noun, nounPlural, getName, renderContent, Form, emptyHint }: {
  kind: ContentKind; noun: string; nounPlural: string; getName: (item: T) => string; renderContent: (item: T) => ReactNode;
  Form: ComponentType<FormProps<T>>; emptyHint: string;
}) {
  const list = useManagedList<T>(kind, noun);
  const [editing, setEditing] = useState<T | null | undefined>(undefined); // undefined = closed, null = creating
  const [deleting, setDeleting] = useState<T | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const { items } = list;

  const onDragEnd = (e: DragEndEvent) => {
    if (!items || !e.over || e.active.id === e.over.id) return;
    void list.reorder(items.findIndex((x) => x.id === e.active.id), items.findIndex((x) => x.id === e.over!.id));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-text-muted">{items ? `${items.length} ${items.length === 1 ? noun.toLowerCase() : nounPlural.toLowerCase()}. Drag, or use the arrows, to change the order shown on the site.` : ' '}</p>
        <Button leadingIcon={<PlusIcon size={18} />} onClick={() => setEditing(null)}>New {noun.toLowerCase()}</Button>
      </div>

      {list.query.error && !items ? <ErrorState message={messageFor(list.query.error)} onRetry={list.query.refetch} />
        : !items ? <div className="space-y-2" aria-busy="true" aria-label={`Loading ${nounPlural.toLowerCase()}`}>{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
        : items.length === 0 ? <EmptyState title={`No ${nounPlural.toLowerCase()} yet`} description={emptyHint} action={<Button onClick={() => setEditing(null)}>New {noun.toLowerCase()}</Button>} />
        : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={items.map((x) => x.id)} strategy={verticalListSortingStrategy}>
              <ul className="space-y-2" aria-label={nounPlural}>
                {items.map((item, i) => (
                  <Row key={item.id} item={item} index={i} count={items.length} name={getName(item)} noun={noun} content={renderContent(item)} busy={list.busy.has(item.id)}
                    onEdit={() => setEditing(item)} onDelete={() => setDeleting(item)} onMove={(to) => void list.reorder(i, to)} onPublished={(v) => void list.setPublished(item.id, v)} />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        )}

      {editing !== undefined && <Form item={editing} onClose={() => setEditing(undefined)} onSaved={(saved) => { list.upsert(saved); setEditing(undefined); }} />}
      <ConfirmDialog open={deleting !== null} title={`Delete this ${noun.toLowerCase()}?`} message={deleting ? `"${getName(deleting)}" will be removed from the site. This cannot be undone.` : ''} confirmLabel="Delete" loading={deletingBusy}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => { if (!deleting) return; setDeletingBusy(true); const ok = await list.remove(deleting.id); setDeletingBusy(false); if (ok) setDeleting(null); }} />
    </div>
  );
}
