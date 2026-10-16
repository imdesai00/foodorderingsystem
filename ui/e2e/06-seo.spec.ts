import { expect, test } from '@playwright/test';
import { ADMIN, ApiClient } from './api';
import { ensureSeeded, loginAsAdmin, settled } from './pages';

let dishSlug = '';
let serviceSlug = '';
test.beforeAll(async () => {
  ({ dishSlug, serviceSlug } = await ensureSeeded());
  // SEO defaults come from Settings (editable in the admin); the setup wizard does not ask for them.
  const api = await ApiClient.create();
  await api.post('/api/auth/login', { email: ADMIN.email, password: ADMIN.password });
  await api.patch('/api/admin/settings', { seo: { defaultTitle: 'Gathered Ladle Kitchen', defaultDescription: 'Home-cooked family meals for pickup and delivery.', ogImageMediaId: null } });
  await api.dispose();
});

test('robots.txt, sitemap and manifest are generated from live data and reachable on the site origin', async ({ request }) => {
  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  const text = await robots.text();
  expect(text).toContain('Disallow: /admin');
  expect(text).toMatch(/Sitemap: https?:\/\/.+\/sitemap\.xml/);

  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain('/menu');
  expect(sitemap).toContain(encodeURIComponent(dishSlug));
  expect(sitemap).toContain(`/services/${serviceSlug}`);

  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.status()).toBe(200);
  const m = await manifest.json();
  expect(m.name).toBeTruthy();
  expect(m.icons.length).toBeGreaterThanOrEqual(3);
  for (const icon of m.icons) expect((await request.get(icon.src)).status()).toBe(200);
});

test('every public page sets a title, description, Open Graph tags and a canonical URL, and is indexable', async ({ page }) => {
  for (const path of ['/', '/menu', '/services', '/catering', '/contact', `/services/${serviceSlug}`]) {
    await page.goto(path);
    await settled(page);
    await expect(page, path).toHaveTitle(/.{4,}/);
    await expect(page.locator('meta[name="description"]'), path).toHaveAttribute('content', /.{10,}/);
    await expect(page.locator('meta[property="og:title"]'), path).toHaveAttribute('content', /.{4,}/);
    await expect(page.locator('meta[property="og:type"]'), path).toHaveAttribute('content', 'website');
    await expect(page.locator('link[rel="canonical"]'), path).toHaveAttribute('href', new RegExp(`^http://localhost:5173${path === '/' ? '/?$' : path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'}`));
    expect(await page.locator('meta[name="robots"]').count(), `${path} must not be noindex`).toBe(0);
  }
});

test('private pages ask not to be indexed: admin, checkout, tracking, account and auth pages', async ({ page }) => {
  await loginAsAdmin(page);
  for (const path of ['/admin', '/admin/orders', '/order', '/track/GL-000001?token=nope', '/orders', '/profile']) {
    await page.goto(path);
    await settled(page);
    await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute('content', /noindex/);
    expect(await page.locator('link[rel="canonical"]').count(), `${path} has no canonical`).toBe(0);
  }
  await page.context().clearCookies();
  for (const path of ['/login', '/register']) {
    await page.goto(path);
    await settled(page);
    await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute('content', /noindex/);
  }
});
