import { useState, type FormEvent } from 'react';
import { req } from '@gl/shared';
import { Button, Card, ConfirmDialog, EditIcon, FormField, IconButton, ImageWithPlaceholder, Input, Modal, TrashIcon } from '@/components/ui';
import { conflictText } from '@/admin/menu/errors';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { ApiHttpError, isCode } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { formatBytes } from './logic';
import type { MediaItem } from './upload';

/** Sentence for a MEDIA_IN_USE rejection, built from the server's `usedBy` list when present. */
export function inUseMessage(err: unknown): string {
  if (isCode(err, 'MEDIA_IN_USE')) {
    const used = (err.details as { usedBy?: string[] } | undefined)?.usedBy;
    return used?.length ? `This image is in use by: ${used.join(', ')}. Replace it there first, then delete it.` : conflictText(err);
  }
  return conflictText(err);
}

export function MediaTile({ media, onChanged }: { media: MediaItem; onChanged: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [alt, setAlt] = useState(media.alt);
  const [altError, setAltError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [blocked, setBlocked] = useState('');

  const label = media.alt || 'Untitled image';
  const saveAlt = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = req.MediaPatchBody.safeParse({ alt });
    if (!parsed.success) { setAltError('Alt text must be 200 characters or fewer.'); return; }
    setAltError(''); setSaving(true);
    try {
      await api.patch(`/api/admin/media/${media.id}`, parsed.data);
      toast.success('Alt text saved.');
      setEditing(false);
      onChanged();
    } catch (err) {
      setAltError(err instanceof ApiHttpError && err.fieldErrors.alt ? err.fieldErrors.alt : conflictText(err));
      toast.error(`Could not save alt text. ${conflictText(err)}`);
    } finally { setSaving(false); }
  };
  const remove = async () => {
    setDeleting(true);
    try {
      await api.delete(`/api/admin/media/${media.id}`);
      setConfirming(false);
      toast.success('Image deleted.');
      onChanged();
    } catch (err) {
      setConfirming(false);
      const text = inUseMessage(err);
      if (isCode(err, 'MEDIA_IN_USE')) setBlocked(text);
      toast.error(text);
    } finally { setDeleting(false); }
  };

  return (
    <li className="list-none">
      <Card className="flex h-full flex-col overflow-hidden">
        <ImageWithPlaceholder media={media} alt="" sizes="(min-width: 1024px) 25vw, 50vw" className="aspect-square w-full" />
        <div className="flex flex-1 flex-col gap-2 p-3">
          <p className="line-clamp-2 break-words text-sm font-medium">{media.alt || <span className="text-text-muted">No alt text</span>}</p>
          <p className="text-xs text-text-muted">{media.width} x {media.height} px, {formatBytes(media.sizeBytes)}, {formatDate(media.createdAt)}</p>
          <div className="mt-auto flex justify-end gap-1">
            <IconButton label={`Edit alt text for ${label}`} size="sm" onClick={() => { setAlt(media.alt); setAltError(''); setEditing(true); }}><EditIcon size={18} /></IconButton>
            <IconButton label={`Delete ${label}`} size="sm" onClick={() => setConfirming(true)}><TrashIcon size={18} /></IconButton>
          </div>
        </div>
      </Card>
      <Modal open={editing} onClose={() => setEditing(false)} title="Edit alt text" size="sm"
        footer={<div className="flex justify-end gap-3"><Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button><Button type="submit" form={`alt-${media.id}`} loading={saving} loadingLabel="Saving">Save alt text</Button></div>}>
        <form id={`alt-${media.id}`} onSubmit={saveAlt} noValidate className="space-y-4">
          <ImageWithPlaceholder media={media} alt="" sizes="320px" className="aspect-video w-full rounded-lg" />
          <FormField label="Alt text" error={altError} hint="Describe the image for people who cannot see it.">
            {(f) => <Input {...f} value={alt} maxLength={200} onChange={(e) => setAlt(e.target.value)} />}
          </FormField>
        </form>
      </Modal>
      <ConfirmDialog open={confirming} title="Delete this image?" message={`${label} will be removed from the library for good. If it is still used somewhere, it will not be deleted.`}
        confirmLabel="Delete image" loading={deleting} onCancel={() => setConfirming(false)} onConfirm={remove} />
      <Modal open={!!blocked} onClose={() => setBlocked('')} title="This image cannot be deleted" size="sm" footer={<div className="flex justify-end"><Button onClick={() => setBlocked('')}>OK</Button></div>}>
        <p role="alert">{blocked}</p>
      </Modal>
    </li>
  );
}
