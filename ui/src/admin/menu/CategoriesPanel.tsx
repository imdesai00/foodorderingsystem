import { useState, type FormEvent } from 'react';
import { req } from '@gl/shared';
import { Badge, Button, ChevronDownIcon, ChevronUpIcon, ConfirmDialog, EditIcon, EmptyState, ErrorState, FormField, IconButton, Input, Modal, PlusIcon, Skeleton, Switch, Textarea, TrashIcon, UtensilsIcon } from '@/components/ui';
import { useToast } from '@/context/ToastContext';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { ApiHttpError, isCode, messageFor } from '@/lib/errors';
import { issuesToErrors } from '@/lib/form';
import { cx } from '@/lib/format';
import type { Dto } from '@/lib/types';
import { conflictText } from './errors';
import { arrayMove, moveTarget } from './logic';
import { SortableShell, useSortableItem } from './sortable';

type Category = Dto<'CategoryAdminDto'>;
const FIELDS = { name: { field: 'name', label: 'Name' }, slug: { field: 'slug', label: 'Slug' }, description: { field: 'description', label: 'Description' } };

function CategoryRow({ cat, index, length, onEdit, onDelete, onMove }: { cat: Category; index: number; length: number; onEdit: () => void; onDelete: () => void; onMove: (dir: -1 | 1) => void }) {
  const { attach, style, dragging, handle } = useSortableItem(cat.id, cat.name, true);
  return (
    <li ref={attach} style={style} className={cx('flex list-none flex-wrap items-center gap-3 border-b border-border bg-surface-raised px-3 py-2 last:border-0', dragging && 'shadow-2')}>
      {handle}
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{cat.name}</p>
        <p className="truncate text-sm text-text-muted">{cat.slug}</p>
      </div>
      <Badge tone={cat.dishCount ? 'primary' : 'neutral'}>{cat.dishCount} {cat.dishCount === 1 ? 'dish' : 'dishes'}</Badge>
      {!cat.isActive && <Badge tone="warning">Hidden</Badge>}
      <div className="flex items-center">
        <IconButton label={`Move ${cat.name} up`} size="sm" disabled={moveTarget(index, -1, length) === null} onClick={() => onMove(-1)}><ChevronUpIcon size={18} /></IconButton>
        <IconButton label={`Move ${cat.name} down`} size="sm" disabled={moveTarget(index, 1, length) === null} onClick={() => onMove(1)}><ChevronDownIcon size={18} /></IconButton>
        <IconButton label={`Edit ${cat.name}`} size="sm" onClick={onEdit}><EditIcon size={18} /></IconButton>
        <IconButton label={`Delete ${cat.name}`} size="sm" onClick={onDelete}><TrashIcon size={18} /></IconButton>
      </div>
    </li>
  );
}

function CategoryForm({ cat, onClose, onSaved }: { cat: Category | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [v, setV] = useState({ name: cat?.name ?? '', slug: cat?.slug ?? '', description: cat?.description ?? '', isActive: cat?.isActive ?? true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { name: v.name.trim(), ...(v.slug.trim() ? { slug: v.slug.trim() } : {}), description: v.description.trim(), isActive: v.isActive };
    const parsed = (cat ? req.CategoryPatchBody : req.CategoryBody).safeParse(body);
    if (!parsed.success) { setErrors(issuesToErrors(parsed.error.issues, FIELDS)); return; }
    setErrors({}); setSaving(true);
    try {
      if (cat) await api.patch(`/api/admin/categories/${cat.id}`, parsed.data); else await api.post('/api/admin/categories', parsed.data);
      toast.success(cat ? 'Category saved.' : 'Category created.');
      onSaved();
    } catch (err) {
      setSaving(false);
      const fe = err instanceof ApiHttpError ? err.fieldErrors : {};
      setErrors(isCode(err, 'CONFLICT') ? { slug: conflictText(err) } : Object.keys(fe).length ? fe : { _form: conflictText(err) });
      toast.error(`Could not save the category. ${conflictText(err)}`);
    }
  };
  return (
    <Modal open onClose={onClose} title={cat ? 'Edit category' : 'New category'} size="sm"
      footer={<div className="flex justify-end gap-3"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="category-form" loading={saving} loadingLabel="Saving">Save category</Button></div>}>
      <form id="category-form" noValidate onSubmit={submit} className="space-y-4">
        {errors._form && <p role="alert" className="text-sm font-medium text-error">{errors._form}</p>}
        <FormField label="Name" required error={errors.name}>{(f) => <Input {...f} value={v.name} maxLength={120} onChange={(e) => setV({ ...v, name: e.target.value })} />}</FormField>
        <FormField label="Slug" error={errors.slug} hint="Leave blank to make it from the name.">{(f) => <Input {...f} value={v.slug} onChange={(e) => setV({ ...v, slug: e.target.value.toLowerCase() })} />}</FormField>
        <FormField label="Description" error={errors.description}>{(f) => <Textarea {...f} rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />}</FormField>
        <label className="flex min-h-touch items-center gap-3"><Switch label="Shown on the menu" checked={v.isActive} onCheckedChange={(isActive) => setV({ ...v, isActive })} /><span>Shown on the menu</span></label>
      </form>
    </Modal>
  );
}

export function CategoriesPanel() {
  const toast = useToast();
  const q = useQuery((signal) => api.get<Category[]>('/api/admin/categories', { signal }), []);
  const [order, setOrder] = useState<{ ids: string[]; base: unknown } | null>(null);
  const [form, setForm] = useState<{ cat: Category | null } | null>(null);
  const [toDelete, setToDelete] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [blocked, setBlocked] = useState<{ name: string; message: string } | null>(null);

  const base = q.data ?? [];
  const items = order && order.base === q.data ? order.ids.flatMap((id) => base.find((c) => c.id === id) ?? []) : base;

  const commit = async (ids: string[]) => {
    setOrder({ ids, base: q.data });
    try {
      await api.patch('/api/admin/categories/reorder', { ids });
      toast.success('New order saved.');
      q.refetch();
    } catch (err) {
      setOrder(null);
      toast.error(`Could not save the new order. ${messageFor(err)}`);
    }
  };
  const ids = items.map((c) => c.id);
  const onReorder = (a: string, o: string) => commit(arrayMove(ids, ids.indexOf(a), ids.indexOf(o)));
  const onMove = (id: string, dir: -1 | 1) => { const from = ids.indexOf(id); const to = moveTarget(from, dir, ids.length); if (to !== null) commit(arrayMove(ids, from, to)); };

  const confirmDelete = async () => {
    if (!toDelete) return;
    const cat = toDelete;
    setDeleting(true);
    try {
      await api.delete(`/api/admin/categories/${cat.id}`);
      setToDelete(null);
      toast.success(`Deleted ${cat.name}.`);
      q.refetch();
    } catch (err) {
      setToDelete(null);
      const message = conflictText(err);
      if (isCode(err, 'CATEGORY_IN_USE')) setBlocked({ name: cat.name, message });
      toast.error(message);
    } finally { setDeleting(false); }
  };

  return (
    <section aria-label="Categories" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-text-muted">Categories group the menu. Drag to set the order customers see.</p>
        <Button leadingIcon={<PlusIcon size={18} />} onClick={() => setForm({ cat: null })}>New category</Button>
      </div>
      <div aria-live="polite" aria-busy={(q.loading && !q.data) || undefined}>
        {q.error !== undefined && !q.data ? <ErrorState message={messageFor(q.error)} onRetry={q.refetch} />
          : !q.data ? <div role="status" aria-label="Loading categories" className="space-y-2 rounded-lg border border-border p-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          : items.length === 0 ? <EmptyState icon={<UtensilsIcon size={32} />} title="No categories yet" description="Create a category before adding dishes." action={<Button onClick={() => setForm({ cat: null })}>New category</Button>} />
          : (
            <SortableShell ids={ids} onReorder={onReorder}>
              <ul aria-label="Categories" className="overflow-hidden rounded-lg border border-border p-0">
                {items.map((c, i) => <CategoryRow key={c.id} cat={c} index={i} length={items.length} onEdit={() => setForm({ cat: c })} onDelete={() => setToDelete(c)} onMove={(d) => onMove(c.id, d)} />)}
              </ul>
            </SortableShell>
          )}
      </div>
      {form && <CategoryForm key={form.cat?.id ?? 'new'} cat={form.cat} onClose={() => setForm(null)} onSaved={() => { setForm(null); q.refetch(); }} />}
      <ConfirmDialog open={!!toDelete} title="Delete this category?" message={`${toDelete?.name ?? 'This category'} will be removed. A category that still has dishes cannot be deleted.`}
        confirmLabel="Delete category" loading={deleting} onCancel={() => setToDelete(null)} onConfirm={confirmDelete} />
      <Modal open={!!blocked} onClose={() => setBlocked(null)} title={`${blocked?.name ?? 'Category'} cannot be deleted`} size="sm" footer={<div className="flex justify-end"><Button onClick={() => setBlocked(null)}>OK</Button></div>}>
        <p role="alert">{blocked?.message}</p>
        <p className="mt-2 text-sm text-text-muted">Move its dishes to another category or delete them, then try again.</p>
      </Modal>
    </section>
  );
}
