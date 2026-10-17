import { Badge, Button, Card, ChevronDownIcon, ChevronUpIcon, IconButton, ImageIcon, ImageWithPlaceholder, Skeleton, Switch, TrashIcon, UndoIcon } from '@/components/ui';
import { cx, money } from '@/lib/format';
import { moveTarget, type Dish, type DishFlag } from './logic';
import { SortableShell, useSortableItem } from './sortable';

export interface DishViewProps {
  items: Dish[];
  locale: string;
  reorder: boolean;
  isPending: (id: string, flag: DishFlag) => boolean;
  onToggle: (dish: Dish, flag: DishFlag, value: boolean) => void;
  onOpen: (dish: Dish) => void;
  onDelete: (dish: Dish) => void;
  onRestore: (dish: Dish) => void;
  onReorder: (activeId: string, overId: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
}

const Thumb = ({ dish, className }: { dish: Dish; className: string }) => (
  <ImageWithPlaceholder media={dish.images[0]} alt="" sizes="96px" className={cx('shrink-0 rounded', className)} fallback={<ImageIcon size={20} aria-hidden="true" />} />
);

function MoveButtons({ dish, index, length, onMove }: { dish: Dish; index: number; length: number; onMove: DishViewProps['onMove'] }) {
  return (
    <>
      <IconButton label={`Move ${dish.name} up`} size="sm" disabled={moveTarget(index, -1, length) === null} onClick={() => onMove(dish.id, -1)}><ChevronUpIcon size={18} /></IconButton>
      <IconButton label={`Move ${dish.name} down`} size="sm" disabled={moveTarget(index, 1, length) === null} onClick={() => onMove(dish.id, 1)}><ChevronDownIcon size={18} /></IconButton>
    </>
  );
}

function RowActions({ dish, onDelete, onRestore }: Pick<DishViewProps, 'onDelete' | 'onRestore'> & { dish: Dish }) {
  return dish.deletedAt
    ? <Button size="sm" variant="secondary" leadingIcon={<UndoIcon size={16} />} onClick={() => onRestore(dish)} aria-label={`Restore ${dish.name}`}>Restore</Button>
    : <IconButton label={`Delete ${dish.name}`} size="sm" onClick={() => onDelete(dish)}><TrashIcon size={18} /></IconButton>;
}

function FlagSwitch({ dish, flag, p }: { dish: Dish; flag: DishFlag; p: DishViewProps }) {
  return <Switch checked={dish[flag]} disabled={!!dish.deletedAt || p.isPending(dish.id, flag)} onCheckedChange={(v) => p.onToggle(dish, flag, v)} label={`${flag === 'available' ? 'Available' : 'Featured'}: ${dish.name}`} />;
}

function TableRow({ dish, index, p }: { dish: Dish; index: number; p: DishViewProps }) {
  const { attach, style, dragging, handle } = useSortableItem(dish.id, dish.name, p.reorder);
  return (
    <tr ref={attach} style={style} className={cx('border-b border-border last:border-0', dragging && 'bg-surface shadow-2', dish.deletedAt && 'opacity-70')}>
      {p.reorder && <td className="w-12 py-2 pl-3">{handle}</td>}
      <td className="px-3 py-2">
        <div className="flex items-center gap-3">
          <Thumb dish={dish} className="h-12 w-12" />
          <div className="min-w-0">
            <button type="button" onClick={() => p.onOpen(dish)} className="block max-w-full truncate rounded text-left font-medium hover:underline">{dish.name}</button>
            <span className="block truncate text-sm text-text-muted">{dish.slug}</span>
            {dish.deletedAt && <Badge tone="error" className="mt-1">Deleted</Badge>}
          </div>
        </div>
      </td>
      <td className="px-3 py-2 max-md:hidden">{dish.category.name}</td>
      <td className="px-3 py-2 text-right tabular-nums">
        {money(dish.priceCents, dish.currency, p.locale)}
        {dish.compareAtPriceCents !== undefined && <span className="block text-sm text-text-muted line-through">{money(dish.compareAtPriceCents, dish.currency, p.locale)}</span>}
      </td>
      <td className="px-3 py-2 text-center"><FlagSwitch dish={dish} flag="available" p={p} /></td>
      <td className="px-3 py-2 text-center max-sm:hidden"><FlagSwitch dish={dish} flag="featured" p={p} /></td>
      <td className="px-3 py-2">
        <div className="flex items-center justify-end gap-1">
          {p.reorder && <MoveButtons dish={dish} index={index} length={p.items.length} onMove={p.onMove} />}
          <RowActions dish={dish} onDelete={p.onDelete} onRestore={p.onRestore} />
        </div>
      </td>
    </tr>
  );
}

export function DishTable(p: DishViewProps) {
  return (
    <div className="relative overflow-x-auto rounded-lg border border-border bg-surface-raised">
      <SortableShell ids={p.items.map((d) => d.id)} onReorder={p.onReorder}>
        <table className="w-full min-w-96 border-collapse text-left">
          <caption className="sr-only">Dishes</caption>
          <thead className="border-b border-border bg-surface text-sm text-text-muted">
            <tr>
              {p.reorder && <th scope="col" className="w-12 py-3 pl-3"><span className="sr-only">Reorder</span></th>}
              <th scope="col" className="px-3 py-3 font-medium">Dish</th>
              <th scope="col" className="px-3 py-3 font-medium max-md:hidden">Category</th>
              <th scope="col" className="px-3 py-3 text-right font-medium">Price</th>
              <th scope="col" className="px-3 py-3 text-center font-medium">Available</th>
              <th scope="col" className="px-3 py-3 text-center font-medium max-sm:hidden">Featured</th>
              <th scope="col" className="px-3 py-3 text-right font-medium"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>{p.items.map((d, i) => <TableRow key={d.id} dish={d} index={i} p={p} />)}</tbody>
        </table>
      </SortableShell>
    </div>
  );
}

function DishCard({ dish, index, p }: { dish: Dish; index: number; p: DishViewProps }) {
  const { attach, style, dragging, handle } = useSortableItem(dish.id, dish.name, p.reorder);
  return (
    <li ref={attach} style={style} className="list-none">
      <Card className={cx('flex h-full flex-col overflow-hidden', dragging && 'shadow-3', dish.deletedAt && 'opacity-70')}>
        <Thumb dish={dish} className="aspect-video w-full rounded-none" />
        <div className="flex flex-1 flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <button type="button" onClick={() => p.onOpen(dish)} className="block max-w-full rounded text-left font-medium hover:underline">{dish.name}</button>
              <span className="text-sm text-text-muted">{dish.category.name}</span>
            </div>
            <span className="shrink-0 tabular-nums font-medium">{money(dish.priceCents, dish.currency, p.locale)}</span>
          </div>
          {dish.deletedAt && <Badge tone="error" className="self-start">Deleted</Badge>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-2"><FlagSwitch dish={dish} flag="available" p={p} />Available</span>
            <span className="inline-flex items-center gap-2"><FlagSwitch dish={dish} flag="featured" p={p} />Featured</span>
          </div>
          <div className="mt-auto flex items-center justify-end gap-1">
            {handle}
            {p.reorder && <MoveButtons dish={dish} index={index} length={p.items.length} onMove={p.onMove} />}
            <RowActions dish={dish} onDelete={p.onDelete} onRestore={p.onRestore} />
          </div>
        </div>
      </Card>
    </li>
  );
}

export function DishCards(p: DishViewProps) {
  return (
    <SortableShell ids={p.items.map((d) => d.id)} layout="grid" onReorder={p.onReorder}>
      <ul aria-label="Dishes" className="grid gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{p.items.map((d, i) => <DishCard key={d.id} dish={d} index={i} p={p} />)}</ul>
    </SortableShell>
  );
}

export function DishListSkeleton({ view }: { view: 'table' | 'cards' }) {
  return (
    <div role="status" aria-label="Loading dishes" className={view === 'cards' ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4' : 'space-y-2 rounded-lg border border-border bg-surface-raised p-3'}>
      {Array.from({ length: view === 'cards' ? 8 : 6 }, (_, i) => view === 'cards' ? <Skeleton key={i} className="h-64 w-full rounded-lg" /> : <Skeleton key={i} className="h-14 w-full" />)}
    </div>
  );
}
