import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { LIMITS, req, slugSchema } from '@gl/shared';

/** The seed files are validated with the very same Zod schemas the API uses (`req.*Body`), plus strictness so a typo'd key fails loudly. */
export class SeedDataError extends Error {
  constructor(message: string) { super(message); this.name = 'SeedDataError'; }
}

const DIR = fileURLToPath(new URL('./data/', import.meta.url));
const readJson = (file: string): unknown => JSON.parse(readFileSync(`${DIR}${file}`, 'utf8'));

const problems = (file: string, e: z.ZodError): string => `${file}: ${e.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`;

const settingKeys = new Set(Object.keys(req.SettingsPatchBody.shape));

const ShopFile = z.strictObject({
  admin: z.strictObject({ name: req.SetupBody.shape.admin.shape.name }),
  business: req.SetupBody.shape.business.strict(),
  settings: z.record(z.string(), z.unknown()).superRefine((v, ctx) => {
    for (const k of Object.keys(v)) if (!settingKeys.has(k)) ctx.addIssue({ code: 'custom', message: `unknown settings key "${k}"` });
  }).transform((v, ctx) => {
    const r = req.SettingsPatchBody.safeParse(v);
    if (r.success) return r.data;
    for (const i of r.error.issues) ctx.addIssue({ code: 'custom', message: i.message, path: i.path });
    return z.NEVER;
  }),
  relativeClosures: z.array(z.strictObject({ daysFromToday: z.number().int().min(1).max(365), reason: z.string().trim().min(1).max(LIMITS.shortText) })).max(20),
});

export const DishFile = req.MenuCreateBody.omit({ categoryId: true, tagIds: true, allergenIds: true, imageIds: true }).extend({
  slug: slugSchema,
  category: slugSchema,
  tags: z.array(slugSchema).max(30).default([]),
  allergens: z.array(slugSchema).max(30).default([]),
  imageAlt: z.string().trim().max(LIMITS.shortText).optional(),
  noImage: z.boolean().optional(),
}).strict();

const MenuFile = z.strictObject({
  tags: z.array(req.TagBody.extend({ slug: slugSchema }).strict()).min(1),
  categories: z.array(req.CategoryBody.extend({ slug: slugSchema }).strict()).min(1),
  dishes: z.array(DishFile).min(1),
});

const ContentFile = z.strictObject({
  home: req.HomeContentBody.strict(),
  testimonials: z.array(req.TestimonialBody.strict()),
  faqs: z.array(req.FaqBody.strict()),
  services: z.array(req.ServiceBody.extend({ slug: slugSchema }).strict()),
});

export type ShopData = z.infer<typeof ShopFile>;
export type MenuData = z.infer<typeof MenuFile>;
export type ContentData = z.infer<typeof ContentFile>;
export interface SeedData { shop: ShopData; menu: MenuData; content: ContentData }

function parse<S extends z.ZodType>(file: string, schema: S): z.infer<S> {
  const r = schema.safeParse(readJson(file));
  if (!r.success) throw new SeedDataError(problems(file, r.error));
  return r.data;
}

/** Reads and validates all three files. Nothing touches the database before this succeeds. */
export function loadSeedData(): SeedData {
  const shop = parse('shop.json', ShopFile);
  const menu = parse('menu.json', MenuFile);
  const content = parse('content.json', ContentFile);
  const issues: string[] = [];
  const dupes = (what: string, keys: string[]) => { for (const k of keys.filter((x, i) => keys.indexOf(x) !== i)) issues.push(`menu.json: duplicate ${what} "${k}"`); };
  dupes('category slug', menu.categories.map((c) => c.slug!));
  dupes('dish slug', menu.dishes.map((d) => d.slug));
  dupes('tag', menu.tags.map((x) => `${x.kind}/${x.slug}`));
  const plain = new Set(menu.tags.filter((x) => x.kind !== 'allergen').map((x) => x.slug));
  const allergens = new Set(menu.tags.filter((x) => x.kind === 'allergen').map((x) => x.slug));
  const cats = new Set(menu.categories.map((c) => c.slug));
  for (const d of menu.dishes) {
    if (!cats.has(d.category)) issues.push(`menu.json: dish "${d.slug}" uses unknown category "${d.category}"`);
    for (const s of d.tags) if (!plain.has(s)) issues.push(`menu.json: dish "${d.slug}" uses unknown (non-allergen) tag "${s}"`);
    for (const s of d.allergens) if (!allergens.has(s)) issues.push(`menu.json: dish "${d.slug}" uses unknown allergen "${s}"`);
    if (d.compareAtPriceCents != null && d.compareAtPriceCents <= d.priceCents) issues.push(`menu.json: dish "${d.slug}" compareAtPriceCents must exceed priceCents`);
  }
  dupes('service slug', content.services.map((s) => s.slug));
  if (issues.length) throw new SeedDataError(issues.join('\n'));
  return { shop, menu, content };
}
