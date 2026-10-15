import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import Cropper from 'react-easy-crop';
import { Button, FormField, ImageIcon, Input, Select } from '@/components/ui';
import { conflictText } from '@/admin/menu/errors';
import { useToast } from '@/context/ToastContext';
import { ApiHttpError } from '@/lib/errors';
import { cx } from '@/lib/format';
import { cropToBlob } from './crop';
import { ALLOWED_TYPES, formatBytes, frameAspect, RATIOS, ratioLabel, validateImageFile, type Area } from './logic';
import { uploadMedia, type MediaItem } from './upload';

export interface CropUploaderProps {
  /** When set, new uploads are cropped to exactly this width/height and the ratio chooser is hidden. */
  aspect?: number;
  onUploaded: (media: MediaItem) => void;
  onCancel?: () => void;
  /** Shown above the drop zone when it is the first step. */
  hint?: string;
}

interface Picked { file: File; src: string }

/** Drop zone / file input, crop-to-ratio with react-easy-crop, alt text, upload with progress. Used by the Media screen and the pickers. */
export function CropUploader({ aspect, onUploaded, onCancel, hint }: CropUploaderProps) {
  const toast = useToast();
  const inputId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [fileError, setFileError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [ratioId, setRatioId] = useState('original');
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const [alt, setAlt] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [failure, setFailure] = useState('');

  const src = picked?.src;
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);

  const choice = RATIOS.find((r) => r.id === ratioId) ?? RATIOS[0]!;
  const lockedOrCropping = aspect !== undefined || choice.value !== null;
  const frame = aspect ?? frameAspect(choice, natural);
  const uploading = progress !== null;

  const pick = (file: File | undefined) => {
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) { setFileError(problem); return; }
    setFileError(''); setFailure(''); setNatural(null); setArea(null); setCrop({ x: 0, y: 0 }); setZoom(1);
    setAlt((a) => a || file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
    setPicked({ file, src: URL.createObjectURL(file) });
  };
  const reset = () => { setPicked(null); setProgress(null); setFailure(''); if (fileInput.current) fileInput.current.value = ''; };

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDragOver(false); pick(e.dataTransfer.files[0]); };

  const submit = async () => {
    if (!picked) return;
    setFailure(''); setProgress(0);
    try {
      const blob = lockedOrCropping && area ? await cropToBlob(picked.src, area, picked.file.type) : picked.file;
      const media = await uploadMedia(blob, picked.file.name, alt.trim(), setProgress);
      toast.success('Image uploaded.');
      onUploaded(media);
      reset();
    } catch (err) {
      setProgress(null);
      const text = err instanceof ApiHttpError ? conflictText(err) : err instanceof Error ? err.message : 'Upload failed. Please try again.';
      setFailure(text);
      toast.error(text);
    }
  };

  if (!picked) {
    return (
      <div className="space-y-3">
        {hint && <p className="text-sm text-text-muted">{hint}</p>}
        <label
          htmlFor={inputId}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDrop}
          className={cx('flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors focus-within:border-primary', dragOver ? 'border-primary bg-primary/5' : 'border-border-strong bg-surface')}
        >
          <ImageIcon size={28} className="text-text-muted" aria-hidden="true" />
          <span className="font-medium">Drop an image here, or choose a file</span>
          <span className="text-sm text-text-muted">JPEG, PNG or WebP, up to 5 MB</span>
          <input ref={fileInput} id={inputId} type="file" accept={ALLOWED_TYPES.join(',')} className="sr-only" aria-label="Image file" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        <p role="alert" className={cx('text-sm font-medium text-error', !fileError && 'sr-only')}>{fileError}</p>
        {onCancel && <div className="flex justify-end"><Button variant="secondary" onClick={onCancel}>Cancel</Button></div>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="relative h-72 overflow-hidden rounded-lg bg-surface" data-testid="crop-stage">
        <Cropper
          image={picked.src} crop={crop} zoom={zoom} aspect={frame} showGrid={lockedOrCropping}
          onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={(_a, px) => setArea(px)}
          onMediaLoaded={(m) => setNatural({ width: m.naturalWidth, height: m.naturalHeight })}
          restrictPosition
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {aspect === undefined ? (
          <FormField label="Crop ratio" hint={choice.value === null ? 'The whole image is uploaded as it is.' : 'Drag the image to position it.'}>
            {(f) => <Select {...f} value={ratioId} disabled={uploading} onChange={(e) => { setRatioId(e.target.value); setCrop({ x: 0, y: 0 }); setZoom(1); }} options={RATIOS.map((r) => ({ value: r.id, label: r.label }))} />}
          </FormField>
        ) : (
          <div><p className="text-sm font-medium">Crop ratio</p><p className="mt-1.5 text-text-muted">{ratioLabel(aspect)} (set by this field)</p></div>
        )}
        {lockedOrCropping && (
          <FormField label="Zoom">
            {(f) => <input {...f} type="range" min={1} max={3} step={0.05} value={zoom} disabled={uploading} onChange={(e) => setZoom(Number(e.target.value))} className="min-h-touch w-full accent-primary" />}
          </FormField>
        )}
      </div>
      <FormField label="Alt text" hint="Describe the image for people who cannot see it.">
        {(f) => <Input {...f} value={alt} maxLength={200} disabled={uploading} onChange={(e) => setAlt(e.target.value)} />}
      </FormField>
      <p className="text-sm text-text-muted">{picked.file.name} ({formatBytes(picked.file.size)})</p>
      <div aria-live="polite">
        {uploading && (
          <div className="space-y-1">
            <progress className="h-2 w-full accent-primary" value={Math.round(progress * 100)} max={100} aria-label="Upload progress" />
            <p className="text-sm text-text-muted">Uploading {Math.round(progress * 100)}%</p>
          </div>
        )}
        {failure && <p role="alert" className="text-sm font-medium text-error">{failure}</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={reset} disabled={uploading}>Choose another image</Button>
        {onCancel && <Button variant="ghost" onClick={onCancel} disabled={uploading}>Cancel</Button>}
        <Button onClick={submit} loading={uploading} loadingLabel="Uploading" disabled={lockedOrCropping && !area}>Upload image</Button>
      </div>
    </div>
  );
}
