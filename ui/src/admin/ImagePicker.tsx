import type { MediaRef } from '@/lib/types';

// Contract (implemented by the Menu/Media work): pick an image from the Media library or upload one with crop-to-ratio.
export interface ImagePickerProps {
  value: MediaRef | null;
  onChange: (media: MediaRef | null) => void;
  label: string;
  /** Crop ratio for NEW uploads (width / height). Omit to upload uncropped. */
  aspect?: number;
  error?: string;
}
export function ImagePicker(_props: ImagePickerProps) { return null; }

export interface MultiImagePickerProps {
  value: MediaRef[];
  onChange: (media: MediaRef[]) => void;
  label: string;
  aspect?: number;
  max?: number;
}
export function MultiImagePicker(_props: MultiImagePickerProps) { return null; }
