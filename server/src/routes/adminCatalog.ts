import type { z } from 'zod';
import type { req } from '@gl/shared';
import { Media } from '../models/index.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { escapeRegex } from '../lib/text.js';
import { pageOf } from '../lib/pagination.js';
import { op } from '../models/_shared.js';
import { Reply, type Handlers } from '../http/route.js';
import { Category, MenuItem, Tag } from '../models/index.js';
import * as catalog from '../services/catalog.js';
import { categoryAdminDto, mediaDto, menuItemDtos, tagDto } from '../services/dto/index.js';
import { deleteMedia, processUpload } from '../services/media.js';
import { requireSettings } from '../services/settings.js';

export function registerAdminCatalog(h: Handlers): void {
  const dishDto = async (d: Parameters<typeof menuItemDtos>[0][number]) => (await menuItemDtos([d], (await requireSettings()).currency))[0]!;
  const snap = (d: { toObject(): object }) => d.toObject();

  // ---------------- menu ----------------
  h.add('admin.menu.list', async ({ query }) => catalog.listMenu(query as z.infer<typeof req.AdminMenuQuery>, (await requireSettings()).currency));
  h.add('admin.menu.create', async ({ body, audit }) => {
    const d = await catalog.createDish(body as z.infer<typeof req.MenuCreateBody>);
    await audit({ action: 'menu.create', entityType: 'MenuItem', entityId: String(d._id), summary: `Created dish "${d.name}"`, after: snap(d) });
    return new Reply(await dishDto(d), 201);
  });
  h.add('admin.menu.reorder', async ({ body, audit }) => {
    await catalog.reorder(catalog.sortable(MenuItem), body.ids, { deletedAt: null });
    await audit({ action: 'menu.reorder', entityType: 'MenuItem', entityId: 'bulk', summary: `Reordered ${body.ids.length} dishes`, after: { ids: body.ids } });
    return { message: 'Order saved' };
  });
  h.add('admin.menu.get', async ({ params }) => {
    const d = await MenuItem.findById(params.id);
    if (!d) throw notFound('Dish');
    return dishDto(d);
  });
  h.add('admin.menu.update', async ({ params, body, audit }) => {
    const { before, after } = await catalog.updateDish(params.id, body as z.infer<typeof req.MenuPatchBody>);
    await audit({ action: 'menu.update', entityType: 'MenuItem', entityId: params.id, summary: `Updated dish "${after.name}"`, before, after: snap(after) });
    return dishDto(after);
  });
  h.add('admin.menu.delete', async ({ params, audit }) => {
    const d = await catalog.softDeleteDish(params.id);
    await audit({ action: 'menu.delete', entityType: 'MenuItem', entityId: params.id, summary: `Deleted dish "${d.name}" (restorable)`, before: { deletedAt: null }, after: { deletedAt: d.deletedAt } });
    return { message: 'Dish deleted' };
  });
  h.add('admin.menu.restore', async ({ params, audit }) => {
    const d = await catalog.restoreDish(params.id);
    await audit({ action: 'menu.restore', entityType: 'MenuItem', entityId: params.id, summary: `Restored dish "${d.name}"` });
    return dishDto(d);
  });
  h.add('admin.menu.availability', async ({ params, body, audit }) => {
    const d = await catalog.setFlag(params.id, 'available', body.available);
    await audit({ action: 'menu.availability', entityType: 'MenuItem', entityId: params.id, summary: `"${d.name}" is now ${d.available ? 'available' : 'unavailable'}`, after: { available: d.available } });
    return dishDto(d);
  });
  h.add('admin.menu.featured', async ({ params, body, audit }) => {
    const d = await catalog.setFlag(params.id, 'featured', body.featured);
    await audit({ action: 'menu.featured', entityType: 'MenuItem', entityId: params.id, summary: `"${d.name}" ${d.featured ? 'featured' : 'unfeatured'}`, after: { featured: d.featured } });
    return dishDto(d);
  });

  // ---------------- categories ----------------
  h.add('admin.categories.list', async () => (await catalog.categoriesWithCounts()).map(({ cat, count }) => categoryAdminDto(cat, count)));
  h.add('admin.categories.create', async ({ body, audit }) => {
    const c = await catalog.createCategory(body as z.infer<typeof req.CategoryBody>);
    await audit({ action: 'category.create', entityType: 'Category', entityId: String(c._id), summary: `Created category "${c.name}"`, after: snap(c) });
    return new Reply(categoryAdminDto(c, 0), 201);
  });
  h.add('admin.categories.reorder', async ({ body, audit }) => {
    await catalog.reorder(catalog.sortable(Category), body.ids, { deletedAt: null });
    await audit({ action: 'category.reorder', entityType: 'Category', entityId: 'bulk', summary: `Reordered ${body.ids.length} categories`, after: { ids: body.ids } });
    return { message: 'Order saved' };
  });
  h.add('admin.categories.update', async ({ params, body, audit }) => {
    const { before, after } = await catalog.updateCategory(params.id, body as z.infer<typeof req.CategoryPatchBody>);
    await audit({ action: 'category.update', entityType: 'Category', entityId: params.id, summary: `Updated category "${after.name}"`, before, after: snap(after) });
    return categoryAdminDto(after, await MenuItem.countDocuments({ categoryId: after._id, deletedAt: null }));
  });
  h.add('admin.categories.delete', async ({ params, audit }) => {
    const c = await catalog.deleteCategory(params.id);
    await audit({ action: 'category.delete', entityType: 'Category', entityId: params.id, summary: `Deleted category "${c.name}"` });
    return { message: 'Category deleted' };
  });

  // ---------------- tags ----------------
  h.add('admin.tags.list', async ({ query }) => (await Tag.find(query.kind ? { kind: query.kind } : {}).sort({ kind: 1, name: 1 })).map(tagDto));
  h.add('admin.tags.create', async ({ body, audit }) => {
    const t = await catalog.createTag(body as z.infer<typeof req.TagBody>);
    await audit({ action: 'tag.create', entityType: 'Tag', entityId: String(t._id), summary: `Created ${t.kind} tag "${t.name}"`, after: snap(t) });
    return new Reply(tagDto(t), 201);
  });
  h.add('admin.tags.update', async ({ params, body, audit }) => {
    const { before, after } = await catalog.updateTag(params.id, body as z.infer<typeof req.TagPatchBody>);
    await audit({ action: 'tag.update', entityType: 'Tag', entityId: params.id, summary: `Updated tag "${after.name}"`, before, after: snap(after) });
    return tagDto(after);
  });
  h.add('admin.tags.delete', async ({ params, audit }) => {
    const t = await catalog.deleteTag(params.id);
    await audit({ action: 'tag.delete', entityType: 'Tag', entityId: params.id, summary: `Deleted tag "${t.name}"` });
    return { message: 'Tag deleted' };
  });

  // ---------------- media ----------------
  h.add('admin.media.upload', async ({ ctx, req: r, user, body, audit }) => {
    if (!r.file) throw ApiError.of('VALIDATION_ERROR', 'No file uploaded', [{ path: ['file'], message: 'required' }]);
    const m = await processUpload(ctx.storage, r.file.buffer, body.alt ?? '', user!._id);
    await audit({ action: 'media.upload', entityType: 'Media', entityId: String(m._id), summary: `Uploaded image ${m.width}x${m.height}`, after: { storageKey: m.storageKey, sizeBytes: m.sizeBytes } });
    return new Reply(mediaDto(m), 201);
  });
  h.add('admin.media.list', async ({ query }) => {
    const filter = query.q ? { alt: op({ $regex: escapeRegex(query.q), $options: 'i' }) } : {};
    const [docs, total] = await Promise.all([Media.find(filter).sort({ createdAt: -1 }).skip((query.page - 1) * query.limit).limit(query.limit), Media.countDocuments(filter)]);
    return pageOf(docs.map(mediaDto), total, query.page, query.limit);
  });
  h.add('admin.media.update', async ({ params, body, audit }) => {
    const m = await Media.findById(params.id);
    if (!m) throw notFound('Media');
    const before = m.alt;
    m.alt = body.alt;
    await m.save();
    await audit({ action: 'media.update', entityType: 'Media', entityId: params.id, summary: 'Edited alt text', before: { alt: before }, after: { alt: m.alt } });
    return mediaDto(m);
  });
  h.add('admin.media.delete', async ({ ctx, params, audit }) => {
    const m = await deleteMedia(ctx.storage, params.id);
    await audit({ action: 'media.delete', entityType: 'Media', entityId: params.id, summary: 'Deleted image', before: { storageKey: m.storageKey } });
    return { message: 'Image deleted' };
  });
}
