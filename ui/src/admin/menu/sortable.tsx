import { type CSSProperties, type ReactNode } from 'react';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripIcon, IconButton } from '@/components/ui';

/** Drag-and-drop context with pointer and keyboard sensors (focus a handle, Space to lift, arrows to move, Space to drop). */
export function SortableShell({ ids, layout = 'list', onReorder, children }: { ids: string[]; layout?: 'list' | 'grid'; onReorder: (activeId: string, overId: string) => void; children: ReactNode }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = ({ active, over }: DragEndEvent) => { if (over && active.id !== over.id) onReorder(String(active.id), String(over.id)); };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={layout === 'grid' ? rectSortingStrategy : verticalListSortingStrategy}>{children}</SortableContext>
    </DndContext>
  );
}

export interface SortableApi { attach: (el: HTMLElement | null) => void; style: CSSProperties; dragging: boolean; handle: ReactNode }

/** Per-item sortable state plus a ready-made drag handle button. When `enabled` is false the handle is omitted. */
export function useSortableItem(id: string, name: string, enabled: boolean): SortableApi {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: !enabled });
  const style: CSSProperties = { transform: CSS.Transform.toString(transform), transition, position: isDragging ? 'relative' : undefined, zIndex: isDragging ? 10 : undefined };
  const handle = enabled ? (
    <IconButton label={`Drag to reorder ${name}`} size="sm" className="cursor-grab touch-none" {...attributes} {...listeners}>
      <GripIcon size={18} />
    </IconButton>
  ) : null;
  return { attach: setNodeRef, style, dragging: isDragging, handle };
}
