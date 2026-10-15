import { clampArea, outputSize, type Area } from './logic';

const load = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('Could not read that image.'));
  img.src = src;
});

/** Draws the chosen region onto a canvas and encodes it as the same mime type the file had. */
export async function cropToBlob(src: string, area: Area, mime: string): Promise<Blob> {
  const img = await load(src);
  const a = clampArea(area, { width: img.naturalWidth, height: img.naturalHeight });
  const out = outputSize(a);
  const canvas = document.createElement('canvas');
  canvas.width = out.width;
  canvas.height = out.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser cannot crop images.');
  ctx.drawImage(img, a.x, a.y, a.width, a.height, 0, 0, out.width, out.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not crop that image.'))), mime, 0.92));
}
