// Requires a real mongod (mongodb-memory-server). Verifies index-level and hook-level behaviour that pure validation cannot.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { searchMenuText } from '../../src/models/MenuItem.js';
import { SlotUsage, reserveSlot, releaseSlot, slotCount, AuditLog, Category, Counter, HomeContent, MenuItem, Order, Settings, User, nextOrderNumber } from '../../src/models/index.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from '../helpers/db.js';
import { createCategory, createMenuItem, createOrder, createSettings, createTag, createUser, menuItemAttrs, oid } from '../factories.js';

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

const dupKey = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: 11000 });

describe('indexes', () => {
  it('User.email is unique case-insensitively (stored lowercase)', async () => {
    await createUser({ email: 'dup@example.test' });
    await dupKey(createUser({ email: 'DUP@example.test' }));
  });

  it('declared partial filters are accepted by this MongoDB version', async () => {
    const idx = await MenuItem.collection.indexes();
    const slug = idx.find((i) => i.name === 'slug_1');
    expect(slug?.unique).toBe(true);
    expect(slug?.partialFilterExpression).toEqual({ deletedAt: { $type: 'null' } });
  });

  it('MenuItem.slug is unique among live dishes but reusable after soft delete', async () => {
    const a = await createMenuItem({ slug: 'dal' });
    await dupKey(createMenuItem({ slug: 'dal' }));
    await MenuItem.updateOne({ _id: a._id }, { deletedAt: new Date() });
    await expect(createMenuItem({ slug: 'dal' })).resolves.toBeDefined();
    // two soft-deleted dishes may share a slug
    const b = await createMenuItem({ slug: 'rice' });
    await MenuItem.updateOne({ _id: b._id }, { deletedAt: new Date() });
    const c = await createMenuItem({ slug: 'rice' });
    await MenuItem.updateOne({ _id: c._id }, { deletedAt: new Date() });
  });

  it('new documents store an explicit null deletedAt (required by the partial index)', async () => {
    const d = await createMenuItem();
    const raw = await MenuItem.collection.findOne({ _id: d._id });
    expect(raw).toHaveProperty('deletedAt', null);
  });

  it('Category.slug partial unique', async () => {
    const a = await createCategory({ slug: 'mains' });
    await dupKey(createCategory({ slug: 'mains' }));
    await Category.updateOne({ _id: a._id }, { deletedAt: new Date() });
    await expect(createCategory({ slug: 'mains' })).resolves.toBeDefined();
  });

  it('Tag is unique per (kind, slug) but the slug may repeat across kinds', async () => {
    await createTag({ slug: 'nuts', kind: 'allergen' });
    await dupKey(createTag({ slug: 'nuts', kind: 'allergen' }));
    await expect(createTag({ slug: 'nuts', kind: 'dietary' })).resolves.toBeDefined();
  });

  it('Order.orderNumber unique; idempotencyKey unique but sparse', async () => {
    const a = await createOrder({ orderNumber: 'GL-000001' });
    await dupKey(createOrder({ orderNumber: a.orderNumber }));
    await createOrder({ idempotencyKey: 'k1' });
    await dupKey(createOrder({ idempotencyKey: 'k1' }));
    await createOrder(); // many orders without a key are fine
    await createOrder();
  });
});

describe('singletons', () => {
  it('Settings allows exactly one document', async () => {
    await createSettings();
    await expect(Settings.create({ _id: 'second', businessName: 'x', currency: 'USD', timezone: 'UTC' })).rejects.toThrow();
    await dupKey(createSettings());
    expect(await Settings.countDocuments()).toBe(1);
  });
  it('HomeContent allows exactly one document', async () => {
    await HomeContent.create({});
    await dupKey(HomeContent.create({}));
    await expect(HomeContent.create({ _id: 'x' })).rejects.toThrow();
  });
  it('Settings _id is immutable (writes to it are ignored, never applied)', async () => {
    const s = await createSettings();
    s.set('_id', 'other');
    await s.save();
    expect(await Settings.countDocuments({ _id: 'settings' })).toBe(1);
    expect(await Settings.countDocuments({ _id: 'other' })).toBe(0);
  });
});

describe('Counter / order numbers', () => {
  it('hands out distinct sequential numbers under concurrency', async () => {
    const nums = await Promise.all(Array.from({ length: 50 }, () => nextOrderNumber()));
    expect(new Set(nums).size).toBe(50);
    expect([...nums].sort()[0]).toBe('GL-000001');
    expect([...nums].sort()[49]).toBe('GL-000050');
    expect((await Counter.findById('order'))?.seq).toBe(50);
  });
});

describe('MenuItem cross-collection invariants', () => {
  it('requires a live category', async () => {
    await expect(MenuItem.create(await menuItemAttrs({ categoryId: oid() }))).rejects.toThrow(/categoryId/);
    const c = await createCategory();
    await Category.updateOne({ _id: c._id }, { deletedAt: new Date() });
    await expect(MenuItem.create(await menuItemAttrs({ categoryId: c._id }))).rejects.toThrow(/categoryId/);
  });
  it('allergenIds must be allergen tags; tagIds must not be', async () => {
    const allergen = await createTag({ kind: 'allergen' });
    const diet = await createTag({ kind: 'dietary' });
    await expect(createMenuItem({ allergenIds: [diet._id] })).rejects.toThrow(/allergenIds/);
    await expect(createMenuItem({ tagIds: [allergen._id] })).rejects.toThrow(/tagIds/);
    await expect(createMenuItem({ tagIds: [diet._id], allergenIds: [allergen._id] })).resolves.toBeDefined();
    await expect(createMenuItem({ tagIds: [oid()] })).rejects.toThrow(/tagIds/);
  });
  it('compareAt must exceed price; serves range ordered', async () => {
    await expect(createMenuItem({ priceCents: 1000, compareAtPriceCents: 1000 })).rejects.toThrow(/compareAtPriceCents/);
    await expect(createMenuItem({ priceCents: 1000, compareAtPriceCents: 1200 })).resolves.toBeDefined();
    await expect(createMenuItem({ servesMin: 4, servesMax: 2 })).rejects.toThrow(/servesMax/);
  });
  it('text index finds dishes by name/description', async () => {
    await createMenuItem({ name: 'Butter Chicken', description: 'creamy tomato gravy' });
    await createMenuItem({ name: 'Palak Paneer' });
    const hits = await searchMenuText('butter');
    expect(hits.map((h) => h.name)).toEqual(['Butter Chicken']);
  });
});

describe('Order persistence', () => {
  it('persists statusHistory transitions via save and rejects illegal ones', async () => {
    const o = await createOrder();
    expect(o.statusHistory).toHaveLength(1);
    o.status = 'confirmed';
    o.statusHistory.push({ status: 'confirmed', at: new Date() });
    await o.save();
    o.status = 'completed';
    o.statusHistory.push({ status: 'completed', at: new Date() });
    await expect(o.save()).rejects.toThrow(/illegal transition/);
  });
  it('orderNumber is immutable (writes to it are ignored, never applied)', async () => {
    const o = await createOrder({ orderNumber: 'GL-000123' });
    o.orderNumber = 'GL-999999';
    await o.save();
    expect((await Order.findById(o._id))?.orderNumber).toBe('GL-000123');
  });
  it('secrets are not selected by default', async () => {
    const o = await createOrder({ guestAccessTokenHash: 'abc', idempotencyRequestHash: 'def' });
    const loaded = await Order.findById(o._id);
    expect(loaded?.guestAccessTokenHash).toBeUndefined();
    expect((await Order.findById(o._id).select('+guestAccessTokenHash'))?.guestAccessTokenHash).toBe('abc');
  });
  it('NoSQL operator injection in filters is neutralised by sanitizeFilter', async () => {
    await createUser({ email: 'victim@example.test' });
    expect(mongoose.get('sanitizeFilter')).toBe(true);
    // the operator object is treated as a literal value, so Mongoose rejects it instead of matching every user
    await expect(User.findOne({ email: { $ne: 'nobody@example.test' } as unknown as string })).rejects.toThrow(/Cast to string/);
  });
  it('indexes exist as specified', async () => {
    const names = (await Order.collection.indexes()).map((i) => JSON.stringify(i.key));
    for (const key of [{ userId: 1, createdAt: -1 }, { customerEmail: 1, createdAt: -1 }, { status: 1, createdAt: -1 }, { 'pickupSlot.date': 1, 'pickupSlot.start': 1 }, { orderNumber: 1 }]) {
      expect(names).toContain(JSON.stringify(key));
    }
  });
});

describe('AuditLog is insert-only', () => {
  const entry = () => ({ actorId: oid(), actorEmail: 'a@b.co', action: 'menu.update', entityType: 'MenuItem', entityId: 'x', summary: 's', changes: { before: { a: 1 }, after: { a: 2, passwordHash: 'h' } } });
  it('can be inserted and stores redacted secrets', async () => {
    const a = await AuditLog.create(entry());
    const raw = await AuditLog.collection.findOne({ _id: a._id });
    expect(raw?.changes.after.passwordHash).toBe('[REDACTED]');
  });
  it('rejects every mutation path', async () => {
    const a = await AuditLog.create(entry());
    await expect(AuditLog.updateOne({ _id: a._id }, { summary: 'x' })).rejects.toThrow(/insert-only/);
    await expect(AuditLog.updateMany({}, { summary: 'x' })).rejects.toThrow(/insert-only/);
    await expect(AuditLog.findOneAndUpdate({ _id: a._id }, { summary: 'x' })).rejects.toThrow(/insert-only/);
    await expect(AuditLog.replaceOne({ _id: a._id }, entry())).rejects.toThrow(/insert-only/);
    await expect(AuditLog.deleteOne({ _id: a._id })).rejects.toThrow(/insert-only/);
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/insert-only/);
    await expect(AuditLog.findOneAndDelete({ _id: a._id })).rejects.toThrow(/insert-only/);
    await expect(a.deleteOne()).rejects.toThrow(/insert-only/);
    a.summary = 'tampered';
    await expect(a.save()).rejects.toThrow();
    expect((await AuditLog.findById(a._id))?.summary).toBe('s');
  });
});

describe('SlotUsage (atomic capacity)', () => {
  it('never exceeds capacity under concurrency', async () => {
    const results = await Promise.all(Array.from({ length: 40 }, () => reserveSlot('2026-07-02', '12:00', 3)));
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(await slotCount('2026-07-02', '12:00')).toBe(3);
    expect(await SlotUsage.countDocuments({ date: '2026-07-02', start: '12:00' })).toBe(1);
  });
  it('release frees exactly one place and never goes negative', async () => {
    await reserveSlot('2026-07-02', '12:30', 1);
    expect(await reserveSlot('2026-07-02', '12:30', 1)).toBe(false);
    await releaseSlot('2026-07-02', '12:30');
    await releaseSlot('2026-07-02', '12:30');
    expect(await slotCount('2026-07-02', '12:30')).toBe(0);
    expect(await reserveSlot('2026-07-02', '12:30', 1)).toBe(true);
  });
  it('slots are independent', async () => {
    expect(await reserveSlot('2026-07-02', '13:00', 1)).toBe(true);
    expect(await reserveSlot('2026-07-02', '13:30', 1)).toBe(true);
    expect(await reserveSlot('2026-07-03', '13:00', 1)).toBe(true);
  });
});
