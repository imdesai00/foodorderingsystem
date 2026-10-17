import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from '../helpers/app.js';
import { loginAs, openShop, orphanId, seedMenu, type Shop } from '../helpers/shop.js';
import { count, eq } from 'drizzle-orm';
import { db } from '../../src/db/client.js';
import * as t from '../../src/db/schema.js';
import { createMedia } from '../factories.js';
import { LocalDiskStorage, S3CompatibleStorage, SAFE_KEY } from '../../src/services/storage.js';
import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

let h: Harness;
let shop: Shop;
beforeAll(async () => { h = await startHarness(); });
afterAll(() => h.stop());
beforeEach(async () => { await h.reset(); shop = await openShop(h); });

const image = (format: 'png' | 'jpeg' | 'webp', w = 1200, h2 = 800) =>
  sharp({ create: { width: w, height: h2, channels: 3, background: { r: 200, g: 80, b: 40 } } })[format]().toBuffer();
const mediaRows = async () => (await db.select({ n: count() }).from(t.media))[0]!.n;
const uploadDir = () => (h.config.storage as { uploadDir: string }).uploadDir;
const upload = (buf: Buffer, name = 'pic.png', type = 'image/png', fields: Record<string, string> = {}, c = shop.admin) => c.upload('/api/admin/media', buf, name, type, fields);

describe('valid uploads', () => {
  it.each([['png', 'image/png'], ['jpeg', 'image/jpeg'], ['webp', 'image/webp']] as const)('accepts %s and processes it with sharp', async (fmt, mime) => {
    const r = await upload(await image(fmt), `pic.${fmt}`, mime, { alt: 'A bowl of dal' }).expect(201);
    const m = r.body.data;
    expect(m).toMatchObject({ width: 1200, height: 800, alt: 'A bowl of dal', mimeType: 'image/webp' });
    expect(m.url).toMatch(/^\/uploads\/[a-f0-9]{32}\.webp$/);
    expect(m.blurDataUrl).toMatch(/^data:image\/webp;base64,/);
    expect(m.blurDataUrl.length).toBeLessThan(2000);
    const formats = m.variants.map((v: { format: string; width: number }) => `${v.format}${v.width}`).sort();
    expect(formats).toEqual(['avif1200', 'avif400', 'avif800', 'webp1200', 'webp400', 'webp800']);
    for (const v of m.variants) expect(existsSync(join(uploadDir(), v.url.split('/').pop()))).toBe(true);
  });

  it('downsizes huge images to 2000px and never upscales small ones', async () => {
    const big = (await upload(await image('png', 3200, 2400)).expect(201)).body.data;
    expect(big).toMatchObject({ width: 2000, height: 1500 });
    expect(big.variants.map((v: { width: number }) => v.width)).toEqual(expect.arrayContaining([400, 800, 1600, 2000]));
    const tiny = (await upload(await image('png', 120, 80)).expect(201)).body.data;
    expect(tiny).toMatchObject({ width: 120, height: 80 });
    expect(Math.max(...tiny.variants.map((v: { width: number }) => v.width))).toBe(120);
  });

  it('stores under random keys, ignoring the client filename entirely', async () => {
    const a = (await upload(await image('png'), '../../etc/passwd.png').expect(201)).body.data;
    const b = (await upload(await image('png'), 'same.png').expect(201)).body.data;
    expect(a.url).not.toContain('passwd');
    expect(a.url).not.toBe(b.url);
    expect(SAFE_KEY.test(a.url.split('/').pop())).toBe(true);
    expect(readdirSync(uploadDir()).every((f) => SAFE_KEY.test(f))).toBe(true);
  });

  it('strips EXIF metadata and re-encodes (an image with an appended payload comes out clean)', async () => {
    const withExif = await sharp(await image('jpeg')).withMetadata({ exif: { IFD0: { Copyright: 'secret-gps-marker' } } }).jpeg().toBuffer();
    const payload = Buffer.concat([withExif, Buffer.from('<script>alert(1)</script>')]);
    const m = (await upload(payload, 'x.jpg', 'image/jpeg').expect(201)).body.data;
    const stored = await (await import('node:fs/promises')).readFile(join(uploadDir(), m.url.split('/').pop()));
    expect(stored.includes(Buffer.from('<script>'))).toBe(false);
    expect(stored.includes(Buffer.from('secret-gps-marker'))).toBe(false);
  });

  it('serves files publicly with immutable caching and nosniff, and rejects traversal / junk keys', async () => {
    const m = (await upload(await image('png')).expect(201)).body.data;
    const r = await h.client().get(m.url).expect(200);
    expect(r.headers['content-type']).toBe('image/webp');
    expect(r.headers['cache-control']).toContain('immutable');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    for (const bad of ['..%2f..%2fetc%2fpasswd', '%2e%2e%2fpackage.json', 'index.html', `${'a'.repeat(32)}.svg`, `${'a'.repeat(32)}.webp`, '....%2f']) {
      expect((await h.client().get(`/uploads/${bad}`)).status, bad).toBe(404);
    }
  });
});

describe('rejected uploads', () => {
  it('400 UPLOAD_INVALID when the content is not an image, whatever Content-Type claims', async () => {
    const filesBefore = readdirSync(uploadDir()).length;
    const r = await upload(Buffer.from('<?php system($_GET[0]); ?>'), 'shell.png', 'image/png').expect(400);
    expect(r.body.code).toBe('UPLOAD_INVALID');
    await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'x.png', 'image/png').expect(400);
    await upload(Buffer.from('GIF89a......'), 'x.png', 'image/png').expect(400);
    expect(readdirSync(uploadDir())).toHaveLength(filesBefore);
    expect(await mediaRows()).toBe(0);
  });
  it('400 for a correct signature with a corrupt body', async () => {
    const png = await image('png');
    await upload(Buffer.concat([png.subarray(0, 40), Buffer.alloc(200, 7)]), 'x.png', 'image/png').expect(400);
    await upload(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3]), 'x.jpg', 'image/jpeg').expect(400);
  });
  it('415 for disallowed declared types (gif, svg, pdf, html)', async () => {
    for (const [name, type] of [['a.gif', 'image/gif'], ['a.svg', 'image/svg+xml'], ['a.pdf', 'application/pdf'], ['a.html', 'text/html']]) {
      expect((await upload(await image('png'), name!, type!)).status, type).toBe(415);
    }
  });
  it('413 UPLOAD_TOO_LARGE above 5 MB, and nothing is stored', async () => {
    const filesBefore = readdirSync(uploadDir()).length;
    const big = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(5 * 1024 * 1024 + 10, 1)]);
    const r = await upload(big).expect(413);
    expect(r.body).toMatchObject({ code: 'UPLOAD_TOO_LARGE', statusCode: 413 });
    expect(readdirSync(uploadDir())).toHaveLength(filesBefore);
  });
  it('400 for a decompression bomb (pixel limit) and for a missing file', async () => {
    const bomb = await sharp({ create: { width: 7000, height: 6000, channels: 3, background: '#fff' } }).png({ compressionLevel: 9 }).toBuffer();
    expect(bomb.length).toBeLessThan(5 * 1024 * 1024);
    expect((await upload(bomb).expect(400)).body.code).toBe('UPLOAD_INVALID');
    expect((await shop.admin.post('/api/admin/media', {}).expect(400)).body.code).toBe('VALIDATION_ERROR');
  });
  it('only admins may upload', async () => {
    const staff = await loginAs(h, 'staff');
    await upload(await image('png'), 'a.png', 'image/png', {}, staff.client).expect(403);
    await upload(await image('png'), 'a.png', 'image/png', {}, h.client()).expect(401);
  });
});

describe('media library', () => {
  it('lists, edits alt text, and deletes unused media together with every stored file', async () => {
    const a = (await upload(await image('png'), 'a.png', 'image/png', { alt: 'Dal bowl' }).expect(201)).body.data;
    await upload(await image('png', 400, 300), 'b.png', 'image/png', { alt: 'Naan' }).expect(201);
    expect((await shop.admin.get('/api/admin/media').expect(200)).body.data.total).toBe(2);
    expect((await shop.admin.get('/api/admin/media?q=naan')).body.data.total).toBe(1);
    expect((await shop.admin.patch(`/api/admin/media/${a.id}`, { alt: 'Updated alt' }).expect(200)).body.data.alt).toBe('Updated alt');
    const files = readdirSync(uploadDir()).length;
    expect(files).toBeGreaterThan(4);
    await shop.admin.delete(`/api/admin/media/${a.id}`).expect(200);
    expect(readdirSync(uploadDir()).length).toBeLessThan(files);
    expect(readdirSync(uploadDir()).some((f) => a.url.endsWith(f))).toBe(false);
    await shop.admin.delete(`/api/admin/media/${a.id}`).expect(404);
  });
  it('409 MEDIA_IN_USE while a dish, the logo, or home content references it', async () => {
    const m = await seedMenu(shop.admin);
    const img = (await upload(await image('png')).expect(201)).body.data;
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { imageIds: [img.id] }).expect(200);
    const r = await shop.admin.delete(`/api/admin/media/${img.id}`).expect(409);
    expect(r.body).toMatchObject({ code: 'MEDIA_IN_USE', details: { usedBy: ['dish'] } });
    expect((await shop.admin.get(`/api/admin/menu/${m.dal.id}`)).body.data.images[0]).toMatchObject({ id: img.id, width: 1200 });
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { imageIds: [] }).expect(200);

    await shop.admin.patch('/api/admin/settings', { logoMediaId: img.id }).expect(200);
    expect((await shop.admin.delete(`/api/admin/media/${img.id}`).expect(409)).body.details.usedBy).toEqual(['settings']);
    expect((await h.client().get('/api/public/settings')).body.data.logo).toMatchObject({ id: img.id, alt: '' });
    await shop.admin.patch('/api/admin/settings', { logoMediaId: null }).expect(200);

    const home = { hero: { eyebrow: '', headline: 'h', subheadline: '', imageMediaId: img.id, primaryCta: null, secondaryCta: null }, trustItems: [], howItWorks: [], whyUs: [], cateringBanner: { active: false, title: '', body: '', imageMediaId: null }, finalCta: { title: '', body: '' } };
    await shop.admin.put('/api/admin/content/home', home).expect(200);
    expect((await shop.admin.delete(`/api/admin/media/${img.id}`).expect(409)).body.details.usedBy).toEqual(['home content']);
    await shop.admin.put('/api/admin/content/home', { ...home, hero: { ...home.hero, imageMediaId: null } }).expect(200);
    await shop.admin.delete(`/api/admin/media/${img.id}`).expect(200);
  });
});

describe('media persistence and references', () => {
  it('stores the row and one variant row per rendition, and the library returns them', async () => {
    const m = (await upload(await image('png'), 'a.png', 'image/png', { alt: '<b>Dal</b> bowl' }).expect(201)).body.data;
    expect(m.alt).toBe('Dal bowl');
    const stored = await db.select().from(t.mediaVariants).where(eq(t.mediaVariants.mediaId, m.id));
    expect(stored).toHaveLength(m.variants.length);
    const listed = (await shop.admin.get('/api/admin/media').expect(200)).body.data.items[0];
    expect(listed.variants).toEqual(m.variants);
    expect(listed.uploadedBy).toEqual(expect.any(String));
    await shop.admin.delete(`/api/admin/media/${m.id}`).expect(200);
    expect(await db.select().from(t.mediaVariants)).toHaveLength(0); // variants go with the row
  });
  it('the library search treats LIKE wildcards literally, and alt edits are sanitised', async () => {
    const a = (await upload(await image('png', 200, 100), 'a.png', 'image/png', { alt: '100% pure' }).expect(201)).body.data;
    await upload(await image('png', 200, 100), 'b.png', 'image/png', { alt: 'other' }).expect(201);
    expect((await shop.admin.get(`/api/admin/media?q=${encodeURIComponent('%')}`)).body.data.total).toBe(1);
    expect((await shop.admin.get('/api/admin/media?q=_')).body.data.total).toBe(0);
    expect((await shop.admin.patch(`/api/admin/media/${a.id}`, { alt: '<i>x</i>y' }).expect(200)).body.data.alt).toBe('xy');
    await shop.admin.patch(`/api/admin/media/${orphanId()}`, { alt: 'x' }).expect(404);
    await shop.admin.delete(`/api/admin/media/${orphanId()}`).expect(404);
  });
  it('409 MEDIA_IN_USE also covers testimonials, services, the OG image and the catering banner, and names every user', async () => {
    const m = await createMedia();
    const tt = (await shop.admin.post('/api/admin/testimonials', { quote: 'q', authorName: 'a', avatarMediaId: m.id }).expect(201)).body.data;
    const svc = (await shop.admin.post('/api/admin/services', { title: 'S', summary: 's', imageMediaId: m.id }).expect(201)).body.data;
    await shop.admin.patch('/api/admin/settings', { seo: { defaultTitle: 'T', defaultDescription: 'D', ogImageMediaId: m.id } }).expect(200);
    const r = await shop.admin.delete(`/api/admin/media/${m.id}`).expect(409);
    expect(r.body).toMatchObject({ code: 'MEDIA_IN_USE', message: 'Media is in use by: settings, testimonial, service', details: { usedBy: ['settings', 'testimonial', 'service'] } });
    await shop.admin.patch(`/api/admin/testimonials/${tt.id}`, { avatarMediaId: null }).expect(200);
    await shop.admin.patch(`/api/admin/services/${svc.id}`, { imageMediaId: null }).expect(200);
    await shop.admin.patch('/api/admin/settings', { seo: { defaultTitle: 'T', defaultDescription: 'D', ogImageMediaId: null } }).expect(200);
    const home = { hero: { eyebrow: '', headline: '', subheadline: '', imageMediaId: null, primaryCta: null, secondaryCta: null }, trustItems: [], howItWorks: [], whyUs: [], cateringBanner: { active: true, title: 'x', body: 'y', imageMediaId: m.id }, finalCta: { title: '', body: '' } };
    await shop.admin.put('/api/admin/content/home', home).expect(200);
    expect((await shop.admin.delete(`/api/admin/media/${m.id}`).expect(409)).body.details.usedBy).toEqual(['home content']);
    await shop.admin.put('/api/admin/content/home', { ...home, cateringBanner: { ...home.cateringBanner, imageMediaId: null } }).expect(200);
    await shop.admin.delete(`/api/admin/media/${m.id}`).expect(200);
  });
  it('a failed delete leaves the files and the row alone', async () => {
    const m = (await upload(await image('png')).expect(201)).body.data;
    const d = (await shop.admin.post('/api/admin/categories', { name: 'C' })).body.data.id;
    const dish = (await shop.admin.post('/api/admin/menu', { name: 'D', priceCents: 100, categoryId: d, imageIds: [m.id] }).expect(201)).body.data;
    const files = readdirSync(uploadDir()).length;
    await shop.admin.delete(`/api/admin/media/${m.id}`).expect(409);
    expect(readdirSync(uploadDir())).toHaveLength(files);
    expect(await mediaRows()).toBe(1);
    expect((await shop.admin.get(`/api/admin/menu/${dish.id}`)).body.data.images).toHaveLength(1);
  });
  it('a delete racing with attaching the media to a dish never leaves a dangling reference', async () => {
    const cat = (await shop.admin.post('/api/admin/categories', { name: 'C' })).body.data.id;
    for (let i = 0; i < 8; i++) {
      const m = await createMedia();
      const dish = (await shop.admin.post('/api/admin/menu', { name: `D${i}`, priceCents: 100, categoryId: cat }).expect(201)).body.data.id;
      const [del, attach] = await Promise.all([shop.admin.delete(`/api/admin/media/${m.id}`), shop.admin.patch(`/api/admin/menu/${dish}`, { imageIds: [m.id] })]);
      expect([200, 409], `delete ${i}`).toContain(del.status);
      expect([200, 400], `attach ${i}`).toContain(attach.status);
      // exactly one side won
      expect(del.status === 200, `winner ${i}`).toBe(attach.status === 400);
      const refs = await db.select().from(t.menuItemImages).where(eq(t.menuItemImages.mediaId, m.id));
      const exists = (await db.select().from(t.media).where(eq(t.media.id, m.id))).length;
      expect(refs.length > 0 ? exists : 1).toBe(1);
      expect(exists === 0 ? refs.length : 0).toBe(0);
    }
  });
});

describe('storage drivers', () => {
  it('LocalDiskStorage refuses keys that could escape its directory', async () => {
    const s = new LocalDiskStorage(uploadDir());
    for (const key of ['../x.webp', '/etc/passwd', 'a/b.webp', '', 'x'.repeat(32) + '.exe']) {
      await expect(s.put(key, Buffer.from('x'), 'image/webp'), key).rejects.toThrow();
      expect(await s.read(key), key).toBeNull();
    }
  });
  it('S3CompatibleStorage issues the right commands and builds public URLs', async () => {
    const sent: unknown[] = [];
    const s3 = new S3CompatibleStorage({ bucket: 'bkt', publicUrl: 'https://cdn.example.test' }, { send: async (c) => { sent.push(c); return {}; } });
    await s3.put('k.webp', Buffer.from('x'), 'image/webp');
    await s3.delete('k.webp');
    expect(sent[0]).toBeInstanceOf(PutObjectCommand);
    expect((sent[0] as PutObjectCommand).input).toMatchObject({ Bucket: 'bkt', Key: 'k.webp', ContentType: 'image/webp', CacheControl: expect.stringContaining('immutable') });
    expect(sent[1]).toBeInstanceOf(DeleteObjectCommand);
    expect(s3.publicUrl('k.webp')).toBe('https://cdn.example.test/k.webp');
    expect((s3 as { read?: unknown }).read).toBeUndefined();
  });
});
