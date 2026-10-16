import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { minorUnitDigits } from '@gl/shared';
import { Badge, Button, Checkbox, ConfirmDialog, Drawer, ErrorState, FormField, IconButton, Input, Select, Skeleton, Switch, Textarea, CloseIcon } from '@/components/ui';
import { MultiImagePicker } from '@/admin/ImagePicker';
import { useSettings } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { ApiHttpError, isCode, messageFor } from '@/lib/errors';
import { focusFirstInvalid } from '@/lib/form';
import type { Dto, Tag } from '@/lib/types';
import { conflictText } from './errors';
import { blankForm, dishToForm, effectiveSlug, formToBody, isDirty, serverFieldErrors, slugify, type Dish, type DishForm } from './logic';

type Category = Dto<'CategoryAdminDto'>;

export interface DishDrawerProps {
  /** 'new' to create, a dish id to edit, null when closed. */
  dishId: string | null;
  categories: Category[];
  tags: Tag[];
  /** Pre-selected category for new dishes (the active filter). */
  defaultCategoryId: string;
  onClose: () => void;
  onSaved: () => void;
}

/** Loads the dish being edited (deep links like ?dish=<id> arrive with only an id) and hosts the editor. */
export function DishDrawer(p: DishDrawerProps) {
  const editing = p.dishId !== null && p.dishId !== 'new';
  const q = useQuery((signal) => api.get<Dish>(`/api/admin/menu/${p.dishId}`, { signal }), [p.dishId], { enabled: editing });
  if (p.dishId === null) return null;
  if (!editing) return <DishEditor key="new" {...p} dish={null} />;
  if (q.data && q.data.id === p.dishId) return <DishEditor key={q.data.id} {...p} dish={q.data} />;
  const missing = isCode(q.error, 'NOT_FOUND', 'VALIDATION_ERROR');
  return (
    <Drawer open onClose={p.onClose} title="Edit dish" className="sm:max-w-xl">
      {q.error !== undefined
        ? <ErrorState title={missing ? 'Dish not found' : undefined} message={missing ? 'It may have been deleted, or the link is wrong.' : messageFor(q.error)} onRetry={missing ? undefined : q.refetch} />
        : <div role="status" aria-label="Loading dish" className="space-y-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-32 w-full" /></div>}
    </Drawer>
  );
}

function DishEditor({ dish, categories, tags, defaultCategoryId, onClose, onSaved }: DishDrawerProps & { dish: Dish | null }) {
  const settings = useSettings();
  const toast = useToast();
  const digits = minorUnitDigits(settings.currency, settings.locale);
  const [initial] = useState(() => (dish ? dishToForm(dish, digits) : blankForm(defaultCategoryId)));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [ingredient, setIngredient] = useState('');

  const dirty = isDirty(form, initial);
  const set = <K extends keyof DishForm>(k: K, v: DishForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const requestClose = () => (dirty && !saving ? setConfirmDiscard(true) : onClose());
  const slug = effectiveSlug(form);
  const toggleId = (k: 'tagIds' | 'allergenIds', id: string) => setForm((f) => ({ ...f, [k]: f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id] }));

  const addIngredient = () => {
    const parts = ingredient.split(',').map((s) => s.trim()).filter((s) => s && !form.ingredients.includes(s));
    if (parts.length) set('ingredients', [...form.ingredients, ...parts]);
    setIngredient('');
  };
  const onIngredientKey = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') { e.preventDefault(); addIngredient(); } };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const root = e.currentTarget;
    const pendingIngredient = ingredient.trim();
    const current = pendingIngredient && !form.ingredients.includes(pendingIngredient) ? { ...form, ingredients: [...form.ingredients, pendingIngredient] } : form;
    const result = formToBody(current, digits, dish ?? undefined);
    if (!result.ok) { setErrors(result.errors); setTimeout(() => focusFirstInvalid(root), 0); return; }
    setErrors({}); setSaving(true);
    try {
      if (dish) await api.patch<Dish>(`/api/admin/menu/${dish.id}`, result.body);
      else await api.post<Dish>('/api/admin/menu', result.body);
      toast.success(dish ? `Saved ${form.name.trim()}.` : `Created ${form.name.trim()}.`);
      onSaved();
    } catch (err) {
      setSaving(false);
      if (err instanceof ApiHttpError && err.code === 'VALIDATION_ERROR') { setErrors(serverFieldErrors(err.fieldErrors)); setTimeout(() => focusFirstInvalid(root), 0); }
      else if (isCode(err, 'CONFLICT')) setErrors({ slug: conflictText(err) });
      else setErrors({ _form: conflictText(err) });
      toast.error(`Could not save the dish. ${conflictText(err)}`);
    }
  };

  const tagsOfKind = (kinds: string[]) => tags.filter((t) => kinds.includes(t.kind));
  const tagGroup = (legend: string, list: Tag[], key: 'tagIds' | 'allergenIds') => list.length > 0 && (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="grid gap-x-4 sm:grid-cols-2">
        {list.map((t) => <Checkbox key={t.id} label={t.name} checked={form[key].includes(t.id)} onChange={() => toggleId(key, t.id)} />)}
      </div>
    </fieldset>
  );

  return (
    <>
      <Drawer open onClose={requestClose} title={dish ? 'Edit dish' : 'New dish'} description={dish ? dish.name : undefined} closeOnBackdrop={false} className="sm:max-w-xl"
        footer={<div className="flex justify-end gap-3"><Button variant="secondary" onClick={requestClose}>Cancel</Button><Button type="submit" form="dish-form" loading={saving} loadingLabel="Saving">Save dish</Button></div>}>
        <form id="dish-form" noValidate onSubmit={submit} className="space-y-5">
          {errors._form && <p role="alert" className="rounded border border-error/40 bg-error/5 p-3 text-sm font-medium text-error-ink">{errors._form}</p>}
          <FormField label="Name" required error={errors.name}>
            {(f) => <Input {...f} value={form.name} maxLength={120} onChange={(e) => set('name', e.target.value)} />}
          </FormField>
          <FormField label="Slug" error={errors.slug} hint={`Web address: /menu/${slug || slugify('')}${form.slugTouched ? '' : ' (made from the name)'}`}>
            {(f) => <Input {...f} value={slug} onChange={(e) => setForm((x) => ({ ...x, slug: e.target.value.toLowerCase(), slugTouched: true }))} />}
          </FormField>
          <FormField label="Description" error={errors.description}>
            {(f) => <Textarea {...f} value={form.description} maxLength={2000} onChange={(e) => set('description', e.target.value)} />}
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Price" required error={errors.price} hint={`In ${settings.currency}`}>
              {(f) => <Input {...f} inputMode="decimal" value={form.price} onChange={(e) => set('price', e.target.value)} />}
            </FormField>
            <FormField label="Compare-at amount" error={errors.compareAt} hint="Optional original price, shown crossed out.">
              {(f) => <Input {...f} inputMode="decimal" value={form.compareAt} onChange={(e) => set('compareAt', e.target.value)} />}
            </FormField>
          </div>
          <FormField label="Category" required error={errors.categoryId}>
            {(f) => <Select {...f} value={form.categoryId} placeholder="Choose a category" onChange={(e) => set('categoryId', e.target.value)} options={categories.map((c) => ({ value: c.id, label: c.isActive ? c.name : `${c.name} (hidden)` }))} />}
          </FormField>
          {tagGroup('Dietary tags', tagsOfKind(['dietary', 'general']), 'tagIds')}
          {tagGroup('Allergens', tagsOfKind(['allergen']), 'allergenIds')}
          {(errors.tagIds || errors.allergenIds) && <p role="alert" className="text-sm font-medium text-error">{errors.tagIds ?? errors.allergenIds}</p>}
          <div className="space-y-2">
            <FormField label="Add ingredient" error={errors.ingredients} hint="Press Enter or comma-separate to add several.">
              {(f) => (
                <div className="flex gap-2">
                  <Input {...f} value={ingredient} maxLength={60} onChange={(e) => setIngredient(e.target.value)} onKeyDown={onIngredientKey} />
                  <Button variant="secondary" onClick={addIngredient} disabled={!ingredient.trim()}>Add</Button>
                </div>
              )}
            </FormField>
            {form.ingredients.length > 0 && (
              <ul aria-label="Ingredients" className="flex flex-wrap gap-2 p-0">
                {form.ingredients.map((name) => (
                  <li key={name} className="list-none">
                    <Badge className="gap-1 py-1 pl-3 pr-1 text-sm">{name}<IconButton label={`Remove ingredient ${name}`} size="sm" className="h-6 w-6" onClick={() => set('ingredients', form.ingredients.filter((x) => x !== name))}><CloseIcon size={14} /></IconButton></Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <FormField label="Badge" error={errors.badge} hint="Short label on the dish card, such as Chef's pick.">
            {(f) => <Input {...f} value={form.badge} maxLength={30} onChange={(e) => set('badge', e.target.value)} />}
          </FormField>
          <div>
            <MultiImagePicker label="Images" value={form.images} onChange={(v) => set('images', v)} aspect={4 / 3} />
            {errors.images && <p role="alert" className="mt-1 text-sm font-medium text-error">{errors.images}</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Serves from" error={errors.servesMin}>
              {(f) => <Input {...f} type="number" min={1} max={100} inputMode="numeric" value={form.servesMin} onChange={(e) => set('servesMin', e.target.value)} />}
            </FormField>
            <FormField label="Serves up to" error={errors.servesMax}>
              {(f) => <Input {...f} type="number" min={1} max={100} inputMode="numeric" value={form.servesMax} onChange={(e) => set('servesMax', e.target.value)} />}
            </FormField>
          </div>
          <div className="flex flex-wrap gap-x-8 gap-y-3">
            <label className="flex min-h-touch items-center gap-3"><Switch label="Available" checked={form.available} onCheckedChange={(v) => set('available', v)} /><span>Available to order</span></label>
            <label className="flex min-h-touch items-center gap-3"><Switch label="Featured" checked={form.featured} onCheckedChange={(v) => set('featured', v)} /><span>Featured on the home page</span></label>
          </div>
        </form>
      </Drawer>
      <ConfirmDialog open={confirmDiscard} title="Discard changes?" message="You have unsaved changes to this dish. If you close now they will be lost." confirmLabel="Discard changes" cancelLabel="Keep editing"
        onCancel={() => setConfirmDiscard(false)} onConfirm={() => { setConfirmDiscard(false); onClose(); }} />
    </>
  );
}
