import { useState, type FormEvent } from 'react';
import { req, TAG_KINDS } from '@gl/shared';
import { Badge, Button, ConfirmDialog, DataTable, EditIcon, EmptyState, FormField, IconButton, Input, Modal, PlusIcon, Select, TrashIcon, type Column } from '@/components/ui';
import { FilterBar } from '@/admin/components';
import { useUrlState } from '@/admin/hooks';
import { useToast } from '@/context/ToastContext';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { ApiHttpError, isCode, messageFor } from '@/lib/errors';
import { issuesToErrors } from '@/lib/form';
import type { Tag } from '@/lib/types';
import { conflictText } from './errors';

const KIND_LABEL: Record<string, string> = { dietary: 'Dietary', allergen: 'Allergen', general: 'General' };
const KIND_OPTIONS = TAG_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] ?? k }));
const FIELDS = { name: { field: 'name', label: 'Name' }, slug: { field: 'slug', label: 'Slug' }, kind: { field: 'kind', label: 'Kind' } };

function TagForm({ tag, defaultKind, onClose, onSaved }: { tag: Tag | null; defaultKind: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [v, setV] = useState({ name: tag?.name ?? '', slug: tag?.slug ?? '', kind: tag?.kind ?? defaultKind });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { name: v.name.trim(), ...(v.slug.trim() ? { slug: v.slug.trim() } : {}), kind: v.kind };
    const parsed = (tag ? req.TagPatchBody : req.TagBody).safeParse(body);
    if (!parsed.success) { setErrors(issuesToErrors(parsed.error.issues, FIELDS)); return; }
    setErrors({}); setSaving(true);
    try {
      if (tag) await api.patch(`/api/admin/tags/${tag.id}`, parsed.data); else await api.post('/api/admin/tags', parsed.data);
      toast.success(tag ? 'Tag saved.' : 'Tag created.');
      onSaved();
    } catch (err) {
      setSaving(false);
      const fe = err instanceof ApiHttpError ? err.fieldErrors : {};
      setErrors(isCode(err, 'CONFLICT') ? { slug: conflictText(err) } : Object.keys(fe).length ? fe : { _form: conflictText(err) });
      toast.error(`Could not save the tag. ${conflictText(err)}`);
    }
  };
  return (
    <Modal open onClose={onClose} title={tag ? 'Edit tag' : 'New tag'} size="sm"
      footer={<div className="flex justify-end gap-3"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="tag-form" loading={saving} loadingLabel="Saving">Save tag</Button></div>}>
      <form id="tag-form" noValidate onSubmit={submit} className="space-y-4">
        {errors._form && <p role="alert" className="text-sm font-medium text-error">{errors._form}</p>}
        <FormField label="Name" required error={errors.name}>{(f) => <Input {...f} value={v.name} maxLength={60} onChange={(e) => setV({ ...v, name: e.target.value })} />}</FormField>
        <FormField label="Kind" required error={errors.kind} hint="Dietary and general tags show as labels; allergens are listed as warnings.">
          {(f) => <Select {...f} value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })} options={KIND_OPTIONS} />}
        </FormField>
        <FormField label="Slug" error={errors.slug} hint="Leave blank to make it from the name.">{(f) => <Input {...f} value={v.slug} onChange={(e) => setV({ ...v, slug: e.target.value.toLowerCase() })} />}</FormField>
      </form>
    </Modal>
  );
}

export function TagsPanel() {
  const toast = useToast();
  const [f, setF] = useUrlState({ kind: '', tab: 'categories' });
  const q = useQuery((signal) => api.get<Tag[]>('/api/admin/tags', { query: { kind: f.kind }, signal }), [f.kind]);
  const [form, setForm] = useState<{ tag: Tag | null } | null>(null);
  const [toDelete, setToDelete] = useState<Tag | null>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async () => {
    if (!toDelete) return;
    const tag = toDelete;
    setDeleting(true);
    try {
      await api.delete(`/api/admin/tags/${tag.id}`);
      setToDelete(null);
      toast.success(`Deleted ${tag.name}.`);
      q.refetch();
    } catch (err) {
      setToDelete(null);
      toast.error(`Could not delete ${tag.name}. ${conflictText(err)}`);
    } finally { setDeleting(false); }
  };

  const columns: Column<Tag>[] = [
    { key: 'name', header: 'Name', cell: (t) => <span className="font-medium">{t.name}</span> },
    { key: 'slug', header: 'Slug', hideOnMobile: true, cell: (t) => <span className="text-text-muted">{t.slug}</span> },
    { key: 'kind', header: 'Kind', cell: (t) => <Badge tone={t.kind === 'allergen' ? 'warning' : t.kind === 'dietary' ? 'success' : 'neutral'}>{KIND_LABEL[t.kind] ?? t.kind}</Badge> },
    { key: 'actions', header: 'Actions', align: 'right', cell: (t) => (
      <span className="inline-flex">
        <IconButton label={`Edit ${t.name}`} size="sm" onClick={() => setForm({ tag: t })}><EditIcon size={18} /></IconButton>
        <IconButton label={`Delete ${t.name}`} size="sm" onClick={() => setToDelete(t)}><TrashIcon size={18} /></IconButton>
      </span>
    ) },
  ];

  return (
    <section aria-label="Tags" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <FilterBar selects={[{ label: 'Kind', value: f.kind, onChange: (v) => setF({ kind: v }), options: [{ value: '', label: 'All kinds' }, ...KIND_OPTIONS] }]} dirty={!!f.kind} onClear={() => setF({ kind: '' })} />
        <Button leadingIcon={<PlusIcon size={18} />} onClick={() => setForm({ tag: null })}>New tag</Button>
      </div>
      <div aria-live="polite">
        <DataTable<Tag> caption="Tags" columns={columns} rows={q.data ?? []} rowKey={(t) => t.id} loading={!q.data && q.error === undefined} error={q.error !== undefined && !q.data ? messageFor(q.error) : null} onRetry={q.refetch}
          empty={<EmptyState title={f.kind ? 'No tags of this kind' : 'No tags yet'} description="Tags label dishes with dietary information and allergens." action={<Button onClick={() => setForm({ tag: null })}>New tag</Button>} />} />
      </div>
      {form && <TagForm key={form.tag?.id ?? 'new'} tag={form.tag} defaultKind={f.kind || 'dietary'} onClose={() => setForm(null)} onSaved={() => { setForm(null); q.refetch(); }} />}
      <ConfirmDialog open={!!toDelete} title="Delete this tag?" message={`${toDelete?.name ?? 'This tag'} will be removed from every dish that uses it.`} confirmLabel="Delete tag" loading={deleting} onCancel={() => setToDelete(null)} onConfirm={confirmDelete} />
    </section>
  );
}
