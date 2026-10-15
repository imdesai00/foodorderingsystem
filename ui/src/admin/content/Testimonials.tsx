import { useId, useState } from 'react';
import { LIMITS, req } from '@gl/shared';
import { ImagePicker } from '@/admin/ImagePicker';
import { Checkbox, FormField, Input, Select, Textarea, StarIcon } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import type { Dto, MediaRef } from '@/lib/types';
import { CollectionPanel, type FormProps } from './CollectionPanel';
import { EntityDialog } from './EntityDialog';
import { resolveMediaRef } from './mediaRefs';
import { useEntityForm } from './useEntityForm';

type Testimonial = Dto<'TestimonialAdminDto'>;

function TestimonialForm({ item, onClose, onSaved }: FormProps<Testimonial>) {
  const formId = useId();
  const [quote, setQuote] = useState(item?.quote ?? '');
  const [authorName, setAuthorName] = useState(item?.authorName ?? '');
  const [authorDetail, setAuthorDetail] = useState(item?.authorDetail ?? '');
  const [rating, setRating] = useState(item?.rating ? String(item.rating) : '');
  const [published, setPublished] = useState(item?.published ?? true);
  const [avatar, setAvatar] = useState<MediaRef | null | undefined>(undefined);
  const resolved = useQuery((signal) => resolveMediaRef(item?.avatarMediaId, signal), [item?.avatarMediaId ?? '']);
  const avatarValue = avatar !== undefined ? avatar : resolved.data ?? null;
  const { errors, saving, submit } = useEntityForm<Testimonial>('testimonials', 'Testimonial', req.TestimonialBody, item?.id, { quote: 'Quote', authorName: 'Name' }, onSaved);

  const send = () => void submit({
    quote: quote.trim(), authorName: authorName.trim(), authorDetail: authorDetail.trim(), published,
    ...(rating ? { rating: Number(rating) } : {}),
    avatarMediaId: avatar !== undefined ? avatar?.id ?? null : item?.avatarMediaId ?? null,
  });

  return (
    <EntityDialog variant="drawer" title={item ? 'Edit testimonial' : 'New testimonial'} formId={formId} saving={saving} onClose={onClose} onSubmit={send} submitLabel="Save testimonial" formError={errors._form}>
      <FormField label="Quote" required error={errors.quote}>{({ required: _r, ...p }) => <Textarea {...p} rows={5} value={quote} maxLength={LIMITS.description} onChange={(e) => setQuote(e.target.value)} />}</FormField>
      <FormField label="Name" required error={errors.authorName}>{({ required: _r, ...p }) => <Input {...p} value={authorName} maxLength={LIMITS.name} onChange={(e) => setAuthorName(e.target.value)} />}</FormField>
      <FormField label="Detail" hint="For example a neighbourhood or occasion." error={errors.authorDetail}>{({ required: _r, ...p }) => <Input {...p} value={authorDetail} maxLength={LIMITS.shortText} onChange={(e) => setAuthorDetail(e.target.value)} />}</FormField>
      <FormField label="Rating" error={errors.rating}>
        {({ required: _r, ...p }) => <Select {...p} value={rating} onChange={(e) => setRating(e.target.value)} options={[...(item?.rating ? [] : [{ value: '', label: 'No rating' }]), ...[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} ${n === 1 ? 'star' : 'stars'}` }))]} />}
      </FormField>
      <ImagePicker label="Photo" aspect={1} value={avatarValue} onChange={setAvatar} error={errors.avatarMediaId} />
      <Checkbox checked={published} onChange={(e) => setPublished(e.target.checked)} label="Published" description="Shown on the home page when checked." />
    </EntityDialog>
  );
}

export default function TestimonialsPanel() {
  return (
    <CollectionPanel<Testimonial> kind="testimonials" noun="Testimonial" nounPlural="Testimonials" Form={TestimonialForm}
      emptyHint="Add a customer quote to build trust on the home page."
      getName={(t) => t.authorName}
      renderContent={(t) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{t.authorName}{t.authorDetail && <span className="font-normal text-text-muted"> - {t.authorDetail}</span>}</p>
          <p className="line-clamp-2 text-sm text-text-muted">{t.quote}</p>
          {t.rating ? <p className="mt-1 flex gap-0.5 text-warning" role="img" aria-label={`${t.rating} out of 5 stars`}>{Array.from({ length: t.rating }, (_, i) => <StarIcon key={i} size={14} className="fill-current" />)}</p> : null}
        </div>
      )} />
  );
}
