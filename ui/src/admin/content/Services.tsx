import { useId, useState } from 'react';
import { LIMITS, req } from '@gl/shared';
import { ImagePicker } from '@/admin/ImagePicker';
import { Checkbox, FormField, Input, Textarea } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import type { Dto, MediaRef } from '@/lib/types';
import { CollectionPanel, type FormProps } from './CollectionPanel';
import { EntityDialog } from './EntityDialog';
import { MarkdownField } from './MarkdownField';
import { resolveMediaRef } from './mediaRefs';
import { useEntityForm } from './useEntityForm';

type Service = Dto<'ServiceAdminDto'>;

function ServiceForm({ item, onClose, onSaved }: FormProps<Service>) {
  const formId = useId();
  const [title, setTitle] = useState(item?.title ?? '');
  const [slug, setSlug] = useState(item?.slug ?? '');
  const [summary, setSummary] = useState(item?.summary ?? '');
  const [body, setBody] = useState(item?.body ?? '');
  const [published, setPublished] = useState(item?.published ?? true);
  const [image, setImage] = useState<MediaRef | null | undefined>(undefined);
  const resolved = useQuery((signal) => resolveMediaRef(item?.imageMediaId, signal), [item?.imageMediaId ?? '']);
  const imageValue = image !== undefined ? image : resolved.data ?? null;
  const { errors, saving, submit } = useEntityForm<Service>('services', 'Service', req.ServiceBody, item?.id, { title: 'Title', summary: 'Summary', slug: 'Address' }, onSaved);
  return (
    <EntityDialog variant="modal" title={item ? 'Edit service' : 'New service'} formId={formId} saving={saving} onClose={onClose} submitLabel="Save service" formError={errors._form}
      onSubmit={() => void submit({
        title: title.trim(), summary: summary.trim(), body, published,
        ...(slug.trim() ? { slug: slug.trim() } : {}),
        imageMediaId: image !== undefined ? image?.id ?? null : item?.imageMediaId ?? null,
      })}>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Title" required error={errors.title}>{({ required: _r, ...p }) => <Input {...p} value={title} maxLength={LIMITS.name} onChange={(e) => setTitle(e.target.value)} />}</FormField>
        <FormField label="Web address" hint={`/services/${slug.trim() || 'generated-from-title'}. Lowercase letters, numbers and dashes.`} error={errors.slug}>{({ required: _r, ...p }) => <Input {...p} value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="Generated from the title" />}</FormField>
      </div>
      <FormField label="Summary" required error={errors.summary} hint="One or two sentences shown on cards.">{({ required: _r, ...p }) => <Textarea {...p} rows={2} value={summary} maxLength={LIMITS.description} onChange={(e) => setSummary(e.target.value)} />}</FormField>
      <MarkdownField label="Details" value={body} onChange={setBody} error={errors.body} maxLength={LIMITS.markdown} rows={10} />
      <ImagePicker label="Image" aspect={3 / 2} value={imageValue} onChange={setImage} error={errors.imageMediaId} />
      <Checkbox checked={published} onChange={(e) => setPublished(e.target.checked)} label="Published" description="Listed on the services page when checked." />
    </EntityDialog>
  );
}

export default function ServicesPanel() {
  return (
    <CollectionPanel<Service> kind="services" noun="Service" nounPlural="Services" Form={ServiceForm} emptyHint="Describe what you offer beyond the menu, such as catering or private dining." getName={(s) => s.title}
      renderContent={(s) => (
        <div className="min-w-0"><p className="truncate font-medium">{s.title} <span className="text-sm font-normal text-text-muted">/{s.slug}</span></p><p className="line-clamp-1 text-sm text-text-muted">{s.summary}</p></div>
      )} />
  );
}
