import { randomBytes } from 'node:crypto';
import { count, sql } from 'drizzle-orm';
import { addDays, req, zonedParts } from '@gl/shared';
import type { AppContext } from '../src/context.js';
import { db } from '../src/db/client.js';
import * as t from '../src/db/schema.js';
import type { AuthUser } from '../src/db/types.js';
import { ApiError } from '../src/lib/ApiError.js';
import { hashPassword, register, verifyEmail } from '../src/services/auth.js';
import { createCategory, createDish, createTag } from '../src/services/catalog.js';
import { createFaq, createService, createTestimonial, saveHome } from '../src/services/content.js';
import type { MediaWithVariants } from '../src/services/dto/media.js';
import { mediaKeys } from '../src/services/media.js';
import { createStaff } from '../src/services/people.js';
import { patchSettings } from '../src/services/settingsAdmin.js';
import { runSetup } from '../src/services/setup.js';
import { loadSeedData, SeedDataError, type SeedData } from './data.js';
import { seedDemoOrders, type DemoOrdersResult } from './demoOrders.js';
import { makeUploader, type Theme } from './images.js';

export const DEFAULT_ADMIN_EMAIL = 'admin@example.test';
export const DEFAULT_STAFF_EMAIL = 'staff@example.test';
export const DEFAULT_CUSTOMER_EMAIL = 'customer@example.test';
export const DEFAULT_ORDER_COUNT = 60;
export const MAX_ORDER_COUNT = 2000;

export type SeedErrorCode = 'NOT_EMPTY' | 'PRODUCTION_RESET' | 'PRODUCTION_DEFAULT_EMAIL' | 'PRODUCTION_DEMO_USERS' | 'INVALID_OPTIONS' | 'INVALID_DATA' | 'FAILED';

/** A refusal or failure with a message meant for the person running the script. `partial` means the database may be half seeded. */
export class SeedError extends Error {
  constructor(readonly code: SeedErrorCode, message: string, readonly partial = false) { super(message); this.name = 'SeedError'; }
}

export interface SeedOptions {
  /** Config, clock and storage. Mail is always replaced by a silent mailer: seeding never sends email. */
  ctx: AppContext;
  /** Truncate every table first (migration bookkeeping is kept) and restart the order-number sequence. */
  reset?: boolean;
  /** `--yes-delete-everything`: required together with `reset` when NODE_ENV=production. */
  yesDeleteEverything?: boolean;
  /** A demo staff member and a demo customer. Refused in production. */
  withUsers?: boolean;
  /** Number of historical orders to create (0 or undefined: none). */
  withOrders?: number;
  /** false = skip generating and uploading images (`--no-images`). */
  images?: boolean;
  /** Where SEED_* variables are read from (default process.env). */
  env?: Record<string, string | undefined>;
  log?: (line: string) => void;
}

export interface SeedCredential { email: string; /** Present ONLY when the script generated it; supplied passwords are never echoed back. */ password?: string; generated: boolean }
export interface SeedResult {
  admin: SeedCredential;
  staff?: SeedCredential;
  customer?: SeedCredential;
  counts: { categories: number; tags: number; dishes: number; images: number; testimonials: number; faqs: number; services: number; closures: number };
  demo?: DemoOrdersResult;
}

const silentMailer = (): AppContext['mailer'] => ({ outbox: [], send: async () => undefined });

function credential(env: Record<string, string | undefined>, key: string, email: string): SeedCredential & { secret: string } {
  const given = env[key]?.trim() ? env[key]! : undefined;
  const secret = given ?? randomBytes(18).toString('base64url');
  return { email, secret, generated: !given, ...(given ? {} : { password: secret }) };
}

const parseEmail = (key: string, value: string): string => {
  const r = req.LoginBody.shape.email.safeParse(value);
  if (!r.success) throw new SeedError('INVALID_OPTIONS', `${key} is not a valid email address: ${value}`);
  return r.data;
};

/** Deletes every public table's rows in one transaction (drizzle's migration table lives in its own schema and is untouched). */
async function wipe(ctx: AppContext, log: (l: string) => void): Promise<void> {
  const files = [
    ...(await db.select({ k: t.media.storageKey }).from(t.media)).map((m) => m.k),
    ...(await db.select({ u: t.mediaVariants.url }).from(t.mediaVariants)).map((v) => v.u.split('/').pop()!),
  ];
  await db.transaction(async (tx) => {
    const names = (await tx.execute(sql`select tablename from pg_tables where schemaname = 'public'`)).rows as { tablename: string }[];
    await tx.execute(sql.raw(`TRUNCATE ${names.map((n) => `"${n.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`));
    await tx.execute(sql`ALTER SEQUENCE order_number_seq RESTART WITH 1`);
  });
  // Best effort: orphaned files are harmless, a failed delete must not abort the reset.
  const keys = [...new Set(files)];
  await Promise.allSettled(keys.map((k) => ctx.storage.delete(k)));
  log(`  reset: truncated all tables, restarted GL- order numbers, removed ${keys.length} stored image files`);
}

/**
 * Seeds development/demo data through the real services (so sanitising, invariants and slot/price logic apply). Needs a connected
 * database (connectDb) with migrations applied. Refuses to touch a database that already has a user or settings row unless `reset`.
 * Steps commit individually (the services own their transactions), so a failure after the first write is reported as `partial`;
 * `--reset` always recovers.
 */
export async function runSeed(opts: SeedOptions): Promise<SeedResult> {
  const log = opts.log ?? (() => undefined);
  const env = opts.env ?? process.env;
  const production = opts.ctx.config.isProduction;
  const withOrders = opts.withOrders ?? 0;
  if (!Number.isInteger(withOrders) || withOrders < 0 || withOrders > MAX_ORDER_COUNT) throw new SeedError('INVALID_OPTIONS', `--with-orders must be an integer between 1 and ${MAX_ORDER_COUNT}`);

  // ---- refusals that need no database ----
  if (opts.reset && production && !opts.yesDeleteEverything) {
    throw new SeedError('PRODUCTION_RESET', 'Refusing to --reset with NODE_ENV=production: this deletes ALL data. If you really mean it, add --yes-delete-everything.');
  }
  const adminEmail = parseEmail('SEED_ADMIN_EMAIL', env.SEED_ADMIN_EMAIL?.trim() || DEFAULT_ADMIN_EMAIL);
  if (production && adminEmail === DEFAULT_ADMIN_EMAIL) {
    throw new SeedError('PRODUCTION_DEFAULT_EMAIL', `Refusing to create the built-in default admin (${DEFAULT_ADMIN_EMAIL}) with NODE_ENV=production. Set SEED_ADMIN_EMAIL (and SEED_ADMIN_PASSWORD) to your own values.`);
  }
  if (production && (opts.withUsers || withOrders > 0)) {
    throw new SeedError('PRODUCTION_DEMO_USERS', 'Refusing to create demo users or demo orders with NODE_ENV=production.');
  }
  let data: SeedData;
  try { data = loadSeedData(); } catch (e) {
    if (e instanceof SeedDataError) throw new SeedError('INVALID_DATA', `The seed data files are invalid:\n${e.message}`);
    throw e;
  }
  const admin = credential(env, 'SEED_ADMIN_PASSWORD', adminEmail);
  const pw = req.SetupBody.shape.admin.shape.password.safeParse(admin.secret);
  if (!pw.success) throw new SeedError('INVALID_OPTIONS', `SEED_ADMIN_PASSWORD must be ${pw.error.issues[0]?.message ?? 'a valid password'} (8 to 72 characters).`);

  // ---- database state ----
  const [[u], [s]] = [await db.select({ n: count() }).from(t.users), await db.select({ n: count() }).from(t.settings)] as const;
  const dirty = u!.n > 0 || s!.n > 0;
  if (dirty && !opts.reset) {
    throw new SeedError('NOT_EMPTY', `The database already has data (${u!.n} users, ${s!.n} settings row). Seeding only runs on an empty database.\nTo wipe it and start over: npm run db:seed:reset -w server   (or add --reset)`);
  }
  if (production) log('  WARNING: NODE_ENV=production. Seed data is for development and demos; remove it before going live.');

  const ctx: AppContext = { ...opts.ctx, mailer: silentMailer() };
  let touched = false;
  try {
    if (opts.reset) { touched = true; await wipe(ctx, log); }
    touched = true;

    // ---- admin + settings row + home row, exactly like the first-run wizard ----
    const setupToken = randomBytes(24).toString('base64url');
    const owner = await runSetup({ ...ctx, config: { ...ctx.config, setupToken } }, req.SetupBody.parse({
      setupToken, admin: { name: data.shop.admin.name, email: adminEmail, password: admin.secret }, business: data.shop.business,
    }));
    log(`  admin: ${owner.email}`);

    // ---- images (real pipeline: sharp variants, blur placeholder, storage driver) ----
    const upload = opts.images === false ? undefined : makeUploader(ctx.storage, owner.id);
    let images = 0;
    const img = async (theme: Theme | 'logo', key: string, alt: string): Promise<MediaWithVariants | undefined> => {
      if (!upload) return undefined;
      images++;
      return upload(theme, key, alt);
    };
    const business = data.shop.business.businessName;
    const [logo, og, hero, cateringImg] = [
      await img('logo', 'logo', `${business} logo`),
      await img('hero', 'og', `${business}: a table set with soups, mains and sides`),
      await img('hero', 'hero', 'A family table spread with bowls of soup, roasted mains and fresh bread'),
      await img('catering', 'catering', 'Family-style catering trays set out for a party'),
    ];

    // ---- settings (hours, zones, tax, slots, banner, SEO, relative closures) ----
    const today = zonedParts(ctx.now(), data.shop.business.timezone).date;
    const closures = data.shop.relativeClosures.map((c) => ({ date: addDays(today, c.daysFromToday), reason: c.reason }));
    await patchSettings(req.SettingsPatchBody.parse({
      ...data.shop.settings, closures, ...(logo ? { logoMediaId: logo.id } : {}),
      seo: { ...data.shop.settings.seo, ...(og ? { ogImageMediaId: og.id } : {}) },
    }));
    log(`  settings: hours, ${data.shop.settings.deliveryZones?.length ?? 0} delivery zones, ${closures.length} upcoming closures`);

    // ---- menu ----
    const tagIds = new Map<string, string>();
    for (const tg of data.menu.tags) tagIds.set(`${tg.kind === 'allergen' ? 'a' : 't'}:${tg.slug}`, (await createTag(req.TagBody.parse(tg))).id);
    const categoryIds = new Map<string, string>();
    for (const c of data.menu.categories) categoryIds.set(c.slug!, (await createCategory(req.CategoryBody.parse(c))).id);
    const theme = (slug: string): Theme => ({ 'soups-and-stews': 'soup', 'mains-and-bowls': 'main', 'sides-and-breads': 'side', desserts: 'dessert', drinks: 'drink' } as Record<string, Theme>)[slug] ?? 'main';
    for (const d of data.menu.dishes) {
      const { category, tags, allergens, imageAlt, noImage, ...fields } = d;
      const image = noImage ? undefined : await img(theme(category), d.slug, imageAlt ?? d.name);
      await createDish(req.MenuCreateBody.parse({
        ...fields, categoryId: categoryIds.get(category), tagIds: tags.map((x) => tagIds.get(`t:${x}`)), allergenIds: allergens.map((x) => tagIds.get(`a:${x}`)),
        ...(image ? { imageIds: [image.id] } : {}),
      }));
    }
    log(`  menu: ${data.menu.categories.length} categories, ${data.menu.tags.length} tags, ${data.menu.dishes.length} dishes`);

    // ---- storefront content ----
    await saveHome(req.HomeContentBody.parse({
      ...data.content.home,
      hero: { ...data.content.home.hero, imageMediaId: hero?.id ?? null },
      cateringBanner: { ...data.content.home.cateringBanner, imageMediaId: cateringImg?.id ?? null },
    }));
    for (const x of data.content.testimonials) await createTestimonial(req.TestimonialBody.parse(x));
    for (const x of data.content.faqs) await createFaq(req.FaqBody.parse(x));
    for (const x of data.content.services) {
      const image = await img('service', x.slug, x.title);
      await createService(req.ServiceBody.parse({ ...x, ...(image ? { imageMediaId: image.id } : {}) }));
    }
    log(`  content: home page, ${data.content.testimonials.length} testimonials, ${data.content.faqs.length} FAQs, ${data.content.services.length} services`);

    const result: SeedResult = {
      admin: { email: admin.email, generated: admin.generated, ...(admin.password ? { password: admin.password } : {}) },
      counts: {
        categories: data.menu.categories.length, tags: data.menu.tags.length, dishes: data.menu.dishes.length, images, testimonials: data.content.testimonials.length,
        faqs: data.content.faqs.length, services: data.content.services.length, closures: closures.length,
      },
    };

    // ---- optional demo accounts ----
    let staffUser: AuthUser | undefined;
    let customerUser: AuthUser | undefined;
    if (opts.withUsers || withOrders > 0) {
      const staff = credential(env, 'SEED_STAFF_PASSWORD', parseEmail('SEED_STAFF_EMAIL', env.SEED_STAFF_EMAIL?.trim() || DEFAULT_STAFF_EMAIL));
      const customer = credential(env, 'SEED_CUSTOMER_PASSWORD', parseEmail('SEED_CUSTOMER_EMAIL', env.SEED_CUSTOMER_EMAIL?.trim() || DEFAULT_CUSTOMER_EMAIL));
      for (const [who, c] of [['staff', staff], ['customer', customer]] as const) {
        const r = req.SetupBody.shape.admin.shape.password.safeParse(c.secret);
        if (!r.success) throw new SeedError('INVALID_OPTIONS', `SEED_${who.toUpperCase()}_PASSWORD must be 8 to 72 characters.`);
      }
      if (opts.withUsers) {
        staffUser = await createStaff(ctx, { name: 'Miguel Delgado', email: staff.email, role: 'staff' });
        // createStaff invites with an unusable password; set the demo one and drop the pending invite link.
        await db.update(t.users).set({ passwordHash: await hashPassword(ctx, staff.secret), passwordResetTokenHash: null, passwordResetExpiresAt: null }).where(sql`${t.users.id} = ${staffUser.id}`);
        const reg = await register(ctx, { name: 'Casey Morgan', email: customer.email, password: customer.secret, phone: '+1 718 555 0101' });
        await verifyEmail(ctx, reg.devToken);
        customerUser = (await db.select().from(t.users).where(sql`${t.users.id} = ${reg.user.id}`))[0] as AuthUser;
        result.staff = { email: staff.email, generated: staff.generated, ...(staff.password ? { password: staff.password } : {}) };
        result.customer = { email: customer.email, generated: customer.generated, ...(customer.password ? { password: customer.password } : {}) };
        log(`  demo users: ${staff.email} (staff), ${customer.email} (customer)`);
      }
    }

    if (withOrders > 0) result.demo = await seedDemoOrders({ ctx, count: withOrders, admin: owner, staff: staffUser, customer: customerUser, log });

    await db.insert(t.auditLogs).values({
      actorId: owner.id, actorEmail: owner.email, action: 'seed.run', entityType: 'System', entityId: 'seed',
      summary: `Seeded demo data (${opts.reset ? 'reset, ' : ''}${result.counts.dishes} dishes${opts.withUsers ? ', demo users' : ''}${withOrders ? `, ${withOrders} orders` : ''}${images ? '' : ', no images'})`,
    });
    return result;
  } catch (e) {
    if (e instanceof SeedError) throw e;
    const why = e instanceof ApiError ? `${e.code}: ${e.message}${e.details ? ` ${JSON.stringify(e.details)}` : ''}` : e instanceof Error ? e.message : String(e);
    throw new SeedError('FAILED', `Seeding failed: ${why}${touched ? '\nThe database may be partially seeded. To wipe it and start over run: npm run db:seed:reset -w server' : ''}`, touched);
  }
}
