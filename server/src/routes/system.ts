import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { db, pingDb } from '../db/client.js';
import { menuItems, services as serviceRows } from '../db/schema.js';
import { CSRF_COOKIE } from '@gl/shared';
import { ApiError } from '../lib/ApiError.js';
import { Reply, SENT, type Handlers } from '../http/route.js';
import { issueCsrf } from '../http/middleware/csrf.js';
import { setSessionCookie } from '../services/auth.js';
import { needsSetup, runSetup } from '../services/setup.js';
import { userDto } from '../services/dto/index.js';
import { getSettings } from '../services/settings.js';
import { escapeHtml } from '../services/mail.js';

const xml = (s: string) => escapeHtml(s);

export function registerSystem(h: Handlers): void {
  h.add('system.health', async () => ({ status: 'ok' as const }));

  h.add('system.ready', async () => {
    try {
      await pingDb();
    } catch {
      throw ApiError.of('SERVICE_UNAVAILABLE', 'Database is not reachable');
    }
    return { status: 'ok' as const };
  });

  h.add('system.csrf', async ({ req, res, ctx }) => ({ csrfToken: issueCsrf(ctx, req.cookies?.[CSRF_COOKIE], res) }));

  h.add('system.setupStatus', async () => ({ needsSetup: await needsSetup() }));

  h.add('system.setup', async ({ ctx, res, body }) => {
    const user = await runSetup(ctx, body);
    setSessionCookie(ctx, res, user);
    return new Reply({ user: userDto(user) }, 201);
  });

  h.add('system.sitemap', async ({ ctx, res }) => {
    const base = ctx.config.frontendUrl;
    const [dishes, services] = await Promise.all([
      db.select({ slug: menuItems.slug, updatedAt: menuItems.updatedAt }).from(menuItems).where(and(eq(menuItems.available, true), isNull(menuItems.deletedAt))).orderBy(desc(menuItems.updatedAt), asc(menuItems.slug)),
      db.select({ slug: serviceRows.slug, updatedAt: serviceRows.updatedAt }).from(serviceRows).where(eq(serviceRows.published, true)).orderBy(asc(serviceRows.sortOrder), asc(serviceRows.slug)),
    ]);
    const url = (loc: string, lastmod?: Date) => `<url><loc>${xml(base + loc)}</loc>${lastmod ? `<lastmod>${lastmod.toISOString()}</lastmod>` : ''}</url>`;
    const body = [
      url('/'), url('/menu', dishes[0]?.updatedAt), url('/services'), url('/catering'), url('/contact'),
      ...dishes.map((d) => url(`/menu?dish=${encodeURIComponent(d.slug)}`, d.updatedAt)),
      ...services.map((s) => url(`/services/${encodeURIComponent(s.slug)}`, s.updatedAt)),
    ].join('');
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`);
    return SENT;
  });

  h.add('system.robots', async ({ ctx, res }) => {
    const lines = [
      'User-agent: *', 'Disallow: /admin', 'Disallow: /api/', 'Disallow: /order', 'Disallow: /orders', 'Disallow: /track/', 'Disallow: /profile', 'Disallow: /login', 'Disallow: /register',
      'Disallow: /forgot-password', 'Disallow: /reset-password', 'Disallow: /verify-email', '', `Sitemap: ${ctx.config.frontendUrl}/sitemap.xml`, '',
    ];
    res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(lines.join('\n'));
    return SENT;
  });

  h.add('system.manifest', async ({ res }) => {
    const s = await getSettings();
    if (!s) throw ApiError.of('NOT_FOUND', 'Not set up yet');
    const short = s.businessName.length > 12 ? s.businessName.slice(0, 12).trimEnd() : s.businessName;
    const manifest = {
      name: s.businessName, short_name: short, description: s.seo.defaultDescription || undefined, lang: s.locale, start_url: '/', scope: '/', display: 'standalone',
      background_color: '#fdfaf5', theme_color: '#bc341c',
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    };
    res.type('application/manifest+json').set('Cache-Control', 'public, max-age=3600').send(JSON.stringify(manifest));
    return SENT;
  });

  h.add('system.uploads', async ({ ctx, res, params }) => {
    const bytes = await ctx.storage.read?.(params.key as string);
    if (!bytes) throw ApiError.of('NOT_FOUND', 'File not found');
    const key = params.key as string;
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(key.endsWith('.avif') ? 'image/avif' : key.endsWith('.png') ? 'image/png' : key.endsWith('.jpg') ? 'image/jpeg' : 'image/webp').send(bytes);
    return SENT;
  });
}
