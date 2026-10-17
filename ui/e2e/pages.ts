import { expect, type Page } from '@playwright/test';
import { ADMIN, ApiClient } from './api';

export const STOREFRONT = ['/', '/menu', '/services', '/catering', '/contact', '/login', '/register', '/forgot-password'];
export const ADMIN_PAGES = ['/admin', '/admin/orders', '/admin/menu', '/admin/taxonomy', '/admin/media', '/admin/content', '/admin/catering', '/admin/inbox', '/admin/customers', '/admin/users', '/admin/settings', '/admin/audit'];

export async function loginAsAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.locator('input[autocomplete="current-password"]').fill(ADMIN.password);
  await page.getByRole('button', { name: /log in/i }).last().click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Waits until the SPA has rendered real content (not just skeletons) and fonts are in. */
export async function settled(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

/** Elements wider than the viewport, to name the culprit when a page scrolls sideways. */
export async function overflowReport(page: Page): Promise<{ scrollWidth: number; innerWidth: number; offenders: string[] }> {
  return page.evaluate(() => {
    const iw = window.innerWidth;
    const offenders: string[] = [];
    document.querySelectorAll('body *').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > iw + 1 && getComputedStyle(el).position !== 'fixed') {
        // ignore anything inside a deliberately scrollable container
        let p = el.parentElement; let scrolls = false;
        while (p && p !== document.body) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { scrolls = true; break; } p = p.parentElement; }
        if (!scrolls && offenders.length < 6) offenders.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} right=${Math.round(r.right)}`);
      }
    });
    return { scrollWidth: document.documentElement.scrollWidth, innerWidth: iw, offenders };
  });
}

export async function ensureSeeded(): Promise<{ dishSlug: string; serviceSlug: string }> {
  const api = await ApiClient.create();
  await api.post('/api/auth/login', { email: ADMIN.email, password: ADMIN.password });
  const { seedContent, seedMenu, openForBusiness } = await import('./api');
  await openForBusiness(api);
  const dishes = await api.get<{ items: { slug: string }[] }>('/api/menu/items?limit=1'); // public list: only dishes that are actually on sale
  let dishSlug = dishes.items[0]?.slug;
  if (!dishSlug) { const m = await seedMenu(api); dishSlug = m.dishes.dal!.slug; }
  const services = await api.get<{ slug: string }[]>('/api/admin/services');
  let serviceSlug = services[0]?.slug;
  if (!serviceSlug) { await seedContent(api); serviceSlug = (await api.get<{ slug: string }[]>('/api/admin/services'))[0]!.slug; }
  await api.dispose();
  return { dishSlug, serviceSlug };
}
