import { useState } from 'react';
import { Button, ChevronDownIcon, IconButton, ImageIcon, ImageWithPlaceholder, Modal, Tabs, TrashIcon } from '@/components/ui';
import { LIMITS } from '@gl/shared';
import type { MediaRef } from '@/lib/types';
import { CropUploader } from './media/CropUploader';
import { LibraryGrid } from './media/LibraryGrid';
import type { MediaItem } from './media/upload';

// Pick an image from the Media library or upload one (cropped to `aspect` when given).
export interface ImagePickerProps {
  value: MediaRef | null;
  onChange: (media: MediaRef | null) => void;
  label: string;
  /** Crop ratio for NEW uploads (width / height). Omit to upload uncropped. */
  aspect?: number;
  error?: string;
}

export interface MultiImagePickerProps {
  value: MediaRef[];
  onChange: (media: MediaRef[]) => void;
  label: string;
  aspect?: number;
  max?: number;
}

interface PickerModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  aspect?: number;
  selectedIds: ReadonlySet<string>;
  /** Called for a library click or a finished upload. */
  onPick: (m: MediaItem, source: 'library' | 'upload') => void;
  footer?: React.ReactNode;
}

function PickerModal({ open, onClose, title, aspect, selectedIds, onPick, footer }: PickerModalProps) {
  const [tab, setTab] = useState('library');
  return (
    <Modal open={open} onClose={onClose} title={title} size="lg" footer={footer}>
      <Tabs label="Image source" value={tab} onValueChange={setTab} tabs={[
        { id: 'library', label: 'Library', content: <LibraryGrid selectedIds={selectedIds} onSelect={(m) => onPick(m, 'library')} /> },
        { id: 'upload', label: 'Upload', content: <CropUploader aspect={aspect} onUploaded={(m) => onPick(m, 'upload')} hint={aspect ? 'The image is cropped to the shape this field needs before it is uploaded.' : undefined} /> },
      ]} />
    </Modal>
  );
}

export function ImagePicker({ value, onChange, label, aspect, error }: ImagePickerProps) {
  const [open, setOpen] = useState(false);
  return (
    <div role="group" aria-label={label} className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <ImageWithPlaceholder media={value} sizes="160px" className="h-24 w-24 shrink-0 rounded-lg border border-border" fallback={<ImageIcon size={28} aria-hidden="true" />} />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setOpen(true)}>{value ? `Change ${label}` : `Choose ${label}`}</Button>
          {value && <Button variant="ghost" leadingIcon={<TrashIcon size={16} />} onClick={() => onChange(null)} aria-label={`Remove ${label}`}>Remove</Button>}
        </div>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-error">{error}</p>}
      <PickerModal open={open} onClose={() => setOpen(false)} title={`Select ${label}`} aspect={aspect} selectedIds={new Set(value ? [value.id] : [])}
        onPick={(m) => { onChange(m); setOpen(false); }} />
    </div>
  );
}

export function MultiImagePicker({ value, onChange, label, aspect, max = LIMITS.maxImagesPerDish }: MultiImagePickerProps) {
  const [open, setOpen] = useState(false);
  const full = value.length >= max;
  const toggle = (m: MediaItem) => {
    if (value.some((v) => v.id === m.id)) onChange(value.filter((v) => v.id !== m.id));
    else if (!full) onChange([...value, m]);
  };
  const move = (i: number, dir: -1 | 1) => {
    const next = [...value];
    const [item] = next.splice(i, 1);
    next.splice(i + dir, 0, item!);
    onChange(next);
  };
  return (
    <div role="group" aria-label={label} className="space-y-3">
      {value.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 p-0 sm:grid-cols-3">
          {value.map((m, i) => (
            <li key={m.id} className="list-none overflow-hidden rounded-lg border border-border bg-surface-raised">
              <ImageWithPlaceholder media={m} sizes="200px" className="aspect-square w-full" />
              <div className="flex items-center justify-between gap-1 p-1">
                <span className="px-1 text-xs text-text-muted">{i === 0 ? 'Main' : i + 1}</span>
                <span className="flex">
                  <IconButton label={`Move ${label} ${i + 1} earlier`} size="sm" disabled={i === 0} onClick={() => move(i, -1)}><ChevronDownIcon size={16} className="rotate-90" /></IconButton>
                  <IconButton label={`Move ${label} ${i + 1} later`} size="sm" disabled={i === value.length - 1} onClick={() => move(i, 1)}><ChevronDownIcon size={16} className="-rotate-90" /></IconButton>
                  <IconButton label={`Remove ${label} ${i + 1}`} size="sm" onClick={() => onChange(value.filter((v) => v.id !== m.id))}><TrashIcon size={16} /></IconButton>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" disabled={full} onClick={() => setOpen(true)}>{`Add ${label}`}</Button>
        <span className="text-sm text-text-muted">{value.length} of {max}</span>
      </div>
      <PickerModal open={open} onClose={() => setOpen(false)} title={`Add ${label}`} aspect={aspect} selectedIds={new Set(value.map((v) => v.id))}
        onPick={(m, source) => { toggle(m); if (source === 'upload' || value.length + 1 >= max) setOpen(false); }}
        footer={<div className="flex items-center justify-between gap-3"><span className="text-sm text-text-muted">{value.length} of {max} selected</span><Button onClick={() => setOpen(false)}>Done</Button></div>} />
    </div>
  );
}
