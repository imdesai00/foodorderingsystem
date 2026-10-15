export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_EDGE = 2400;

/** Client-side pre-check; the server re-checks size, type and magic bytes. Returns a message or null. */
export function validateImageFile(f: { type: string; size: number }): string | null {
  if (!(ALLOWED_TYPES as readonly string[]).includes(f.type)) return 'Choose a JPEG, PNG or WebP image.';
  if (f.size > MAX_BYTES) return 'That image is larger than 5 MB.';
  if (f.size === 0) return 'That file is empty.';
  return null;
}

export interface RatioChoice { id: string; label: string; /** width / height; null keeps the original image uncropped */ value: number | null }
export const RATIOS: RatioChoice[] = [
  { id: 'original', label: 'Original (no crop)', value: null },
  { id: '1:1', label: '1:1 Square', value: 1 },
  { id: '4:3', label: '4:3', value: 4 / 3 },
  { id: '3:2', label: '3:2', value: 3 / 2 },
  { id: '16:9', label: '16:9 Wide', value: 16 / 9 },
];

/** The aspect the cropper frame uses: the chosen ratio, or the image's own when keeping the original. */
export function frameAspect(choice: RatioChoice, natural: { width: number; height: number } | null, fallback = 4 / 3): number {
  if (choice.value !== null) return choice.value;
  return natural && natural.height > 0 ? natural.width / natural.height : fallback;
}

/** Human label for a locked aspect: "4:3" when it is a known ratio, otherwise "1.78:1". */
export function ratioLabel(aspect: number): string {
  const known = RATIOS.find((r) => r.value !== null && Math.abs(r.value - aspect) < 0.01);
  return known ? known.id : `${Math.round(aspect * 100) / 100}:1`;
}

export interface Area { x: number; y: number; width: number; height: number }

/** Source rectangle clamped to the image, in whole pixels (the cropper can report fractions a hair outside). */
export function clampArea(a: Area, natural: { width: number; height: number }): Area {
  const x = Math.max(0, Math.min(Math.round(a.x), natural.width - 1));
  const y = Math.max(0, Math.min(Math.round(a.y), natural.height - 1));
  return { x, y, width: Math.max(1, Math.min(Math.round(a.width), natural.width - x)), height: Math.max(1, Math.min(Math.round(a.height), natural.height - y)) };
}

/** Output canvas size: the crop's own pixels, scaled down (never up) so the longest edge is at most `maxEdge`. */
export function outputSize(area: Pick<Area, 'width' | 'height'>, maxEdge = MAX_EDGE): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(area.width, area.height));
  return { width: Math.max(1, Math.round(area.width * scale)), height: Math.max(1, Math.round(area.height * scale)) };
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
