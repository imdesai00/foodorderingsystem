#!/usr/bin/env node
// Renders the brand mark (public/favicon.svg) to the PNG sizes browsers and installed apps ask for. Run after changing the SVG:  node scripts/make-icons.mjs
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const pub = resolve(fileURLToPath(new URL('.', import.meta.url)), '../public');
const svg = readFileSync(resolve(pub, 'favicon.svg'));
mkdirSync(resolve(pub, 'icons'), { recursive: true });
const png = (size, out) => sharp(svg, { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toFile(resolve(pub, out));
await png(192, 'icons/icon-192.png');
await png(512, 'icons/icon-512.png');
await png(180, 'apple-touch-icon.png');
await png(32, 'favicon-32.png');
// Maskable: launchers crop to a circle/squircle, so the mark must sit inside the central 80%: render at 62% on the brand colour.
const inner = await sharp(svg, { density: 384 }).resize(Math.round(512 * 0.62)).png().toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: '#bc341c' } }).composite([{ input: inner, gravity: 'centre' }]).png({ compressionLevel: 9 }).toFile(resolve(pub, 'icons/maskable-512.png'));
console.log('icons written to public/');
