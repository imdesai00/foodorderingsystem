import sharp from 'sharp';
import type { MediaWithVariants } from '../src/services/dto/media.js';
import { processUpload } from '../src/services/media.js';
import type { StorageService } from '../src/services/storage.js';
import { hash32, mulberry32, type Rng } from './rng.js';

/**
 * Deterministic artwork. Nothing binary is committed: each image is drawn as SVG from the brand palette (ui/src/styles/tokens.css),
 * rasterised with sharp and pushed through the real upload pipeline (processUpload), so media rows, variants and blur placeholders are genuine.
 * The same key always yields the same picture. No text is drawn, so no fonts are needed.
 */
type Rgb = readonly [number, number, number];
const BRAND = { primary: [188, 52, 28], secondary: [47, 94, 60], accent: [240, 172, 48], bg: [253, 250, 245], surface: [247, 241, 232], text: [38, 30, 26], white: [255, 255, 255] } as const satisfies Record<string, Rgb>;

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hex = (c: Rgb): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const f = (n: number): string => n.toFixed(1);

export type Theme = 'soup' | 'main' | 'side' | 'dessert' | 'drink' | 'hero' | 'catering' | 'service';
interface Palette { from: Rgb; to: Rgb; food: Rgb }
const PALETTES: Record<Theme, Palette> = {
  soup: { from: mix(BRAND.accent, BRAND.bg, 0.5), to: mix(BRAND.primary, BRAND.bg, 0.4), food: BRAND.primary },
  main: { from: mix(BRAND.text, BRAND.secondary, 0.45), to: mix(BRAND.primary, BRAND.text, 0.45), food: BRAND.accent },
  side: { from: mix(BRAND.secondary, BRAND.bg, 0.45), to: mix(BRAND.accent, BRAND.bg, 0.4), food: BRAND.secondary },
  dessert: { from: mix(BRAND.accent, BRAND.bg, 0.35), to: mix(BRAND.primary, BRAND.bg, 0.6), food: mix(BRAND.text, BRAND.primary, 0.3) },
  drink: { from: mix(BRAND.secondary, BRAND.bg, 0.6), to: mix(BRAND.accent, BRAND.bg, 0.5), food: mix(BRAND.primary, BRAND.accent, 0.2) },
  hero: { from: mix(BRAND.text, BRAND.primary, 0.35), to: mix(BRAND.primary, BRAND.accent, 0.35), food: BRAND.accent },
  catering: { from: mix(BRAND.secondary, BRAND.text, 0.35), to: mix(BRAND.secondary, BRAND.accent, 0.4), food: BRAND.primary },
  service: { from: mix(BRAND.accent, BRAND.primary, 0.3), to: mix(BRAND.secondary, BRAND.bg, 0.35), food: BRAND.primary },
};

const defs = (id: string, p: Palette): string => `<defs>
  <linearGradient id="${id}bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hex(p.from)}"/><stop offset="1" stop-color="${hex(p.to)}"/></linearGradient>
  <radialGradient id="${id}food" cx="0.4" cy="0.35" r="0.8"><stop offset="0" stop-color="${hex(mix(p.food, BRAND.white, 0.25))}"/><stop offset="1" stop-color="${hex(mix(p.food, BRAND.text, 0.2))}"/></radialGradient>
  <filter id="${id}blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="14"/></filter>
</defs>`;

/** A plate seen from above: soft shadow, rim, well, a disc of food with scattered garnish and a little steam. */
function plate(id: string, p: Palette, r: Rng, cx: number, cy: number, rad: number): string {
  const out: string[] = [];
  out.push(`<ellipse cx="${f(cx + rad * 0.06)}" cy="${f(cy + rad * 0.12)}" rx="${f(rad * 1.04)}" ry="${f(rad * 1.0)}" fill="${hex(BRAND.text)}" opacity="0.28" filter="url(#${id}blur)"/>`);
  out.push(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(rad)}" fill="${hex(BRAND.white)}"/>`);
  out.push(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(rad * 0.97)}" fill="none" stroke="${hex(mix(BRAND.surface, BRAND.text, 0.12))}" stroke-width="${f(rad * 0.025)}"/>`);
  out.push(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(rad * 0.76)}" fill="${hex(BRAND.surface)}"/>`);
  out.push(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(rad * 0.58)}" fill="url(#${id}food)"/>`);
  const garnish = [BRAND.accent, BRAND.secondary, BRAND.bg, mix(BRAND.primary, BRAND.white, 0.4)];
  for (let i = 0; i < 16; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * rad * 0.5;
    out.push(`<circle cx="${f(cx + Math.cos(a) * d)}" cy="${f(cy + Math.sin(a) * d)}" r="${f(rad * (0.018 + r() * 0.04))}" fill="${hex(garnish[Math.floor(r() * garnish.length)]!)}" opacity="${f(0.55 + r() * 0.4)}"/>`);
  }
  return out.join('\n');
}

function backdrop(id: string, w: number, h: number, p: Palette, r: Rng): string {
  const out = [`<rect width="${w}" height="${h}" fill="url(#${id}bg)"/>`];
  for (let i = 0; i < 7; i++) out.push(`<circle cx="${f(r() * w)}" cy="${f(r() * h)}" r="${f((0.06 + r() * 0.16) * Math.min(w, h))}" fill="${hex(BRAND.white)}" opacity="${f(0.05 + r() * 0.1)}"/>`);
  out.push(`<rect y="${f(h * 0.68)}" width="${w}" height="${f(h * 0.32)}" fill="${hex(BRAND.bg)}" opacity="0.14"/>`);
  return out.join('\n');
}

const svg = (w: number, h: number, body: string): Buffer => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);

export function artwork(theme: Theme, key: string, w: number, h: number): Buffer {
  const r = mulberry32(hash32(`${theme}:${key}`));
  const p = PALETTES[theme];
  const id = `a${hash32(key).toString(16)}`;
  const parts = [defs(id, p), backdrop(id, w, h, p, r)];
  if (theme === 'hero' || theme === 'catering') {
    // A table spread: one large plate and a few smaller ones around it.
    const base = Math.min(w, h);
    parts.push(plate(id, p, r, w * 0.68, h * 0.5, base * 0.36));
    parts.push(plate(id, p, r, w * 0.38, h * 0.74, base * 0.2));
    parts.push(plate(id, p, r, w * 0.92, h * 0.86, base * 0.2));
    parts.push(plate(id, p, r, w * 0.5, h * 0.2, base * 0.14));
  } else if (theme === 'service') {
    parts.push(plate(id, p, r, w * 0.5, h * 0.52, Math.min(w, h) * 0.36));
    parts.push(plate(id, p, r, w * 0.84, h * 0.2, Math.min(w, h) * 0.14));
  } else {
    parts.push(plate(id, p, r, w * 0.5, h * 0.52, Math.min(w, h) * 0.4));
  }
  return svg(w, h, parts.join('\n'));
}

export function logoArt(size = 512): Buffer {
  const s = size / 512;
  return svg(size, size, `<rect width="${size}" height="${size}" rx="${f(110 * s)}" fill="${hex(BRAND.primary)}"/>
<line x1="${f(360 * s)}" y1="${f(120 * s)}" x2="${f(215 * s)}" y2="${f(330 * s)}" stroke="${hex(BRAND.surface)}" stroke-width="${f(30 * s)}" stroke-linecap="round"/>
<circle cx="${f(190 * s)}" cy="${f(350 * s)}" r="${f(92 * s)}" fill="${hex(BRAND.surface)}"/>
<circle cx="${f(190 * s)}" cy="${f(350 * s)}" r="${f(62 * s)}" fill="${hex(BRAND.accent)}"/>`);
}

export type Upload = (theme: Theme | 'logo', key: string, alt: string, size?: { w: number; h: number }) => Promise<MediaWithVariants>;

/** Modest sizes keep seeding quick (AVIF encoding dominates); the pipeline still produces 400 and full-width variants. */
const SIZES: Record<Theme | 'logo', { w: number; h: number }> = {
  soup: { w: 800, h: 600 }, main: { w: 800, h: 600 }, side: { w: 800, h: 600 }, dessert: { w: 800, h: 600 }, drink: { w: 800, h: 600 },
  hero: { w: 1280, h: 720 }, catering: { w: 1000, h: 667 }, service: { w: 800, h: 533 }, logo: { w: 256, h: 256 },
};

/** Returns an uploader bound to a storage driver and an uploading user; every call goes through the real media pipeline. */
export function makeUploader(storage: StorageService, uploadedBy: string): Upload {
  return async (theme, key, alt, size) => {
    const { w, h } = size ?? SIZES[theme];
    const png = await sharp(theme === 'logo' ? logoArt(w) : artwork(theme, key, w, h)).png().toBuffer();
    return processUpload(storage, png, alt, uploadedBy);
  };
}
