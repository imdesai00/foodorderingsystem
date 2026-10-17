import { expect, test } from '@playwright/test';
import { ADMIN_PAGES, STOREFRONT, ensureSeeded, loginAsAdmin, overflowReport, settled } from './pages';

const STORE_WIDTHS = [360, 768, 1024, 1440];
const ADMIN_WIDTHS = [360, 768, 1024, 1440];
let dishSlug = '';
let serviceSlug = '';
test.beforeAll(async () => { ({ dishSlug, serviceSlug } = await ensureSeeded()); });

for (const width of STORE_WIDTHS) {
  test(`storefront has no horizontal scroll at ${width}px`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await ctx.newPage();
    const problems: string[] = [];
    for (const path of [...STOREFRONT, `/menu?dish=${dishSlug}`, `/services/${serviceSlug}`, '/track/GL-000001?token=nope']) {
      await page.goto(path);
      await settled(page);
      const r = await overflowReport(page);
      if (r.scrollWidth > r.innerWidth + 1) problems.push(`${path}: scrollWidth ${r.scrollWidth} > ${r.innerWidth} :: ${r.offenders.join(' | ')}`);
    }
    // checkout with something in the cart, on every step reachable without data entry
    await page.goto('/menu');
    await page.getByRole('button', { name: /^Add .* to cart$/ }).first().click();
    await page.goto('/order');
    await settled(page);
    const r = await overflowReport(page);
    if (r.scrollWidth > r.innerWidth + 1) problems.push(`/order: scrollWidth ${r.scrollWidth} > ${r.innerWidth} :: ${r.offenders.join(' | ')}`);
    expect(problems, problems.join('\n')).toEqual([]);
    await ctx.close();
  });
}

for (const width of ADMIN_WIDTHS) {
  test(`admin has no horizontal scroll at ${width}px`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await ctx.newPage();
    await loginAsAdmin(page);
    const problems: string[] = [];
    for (const path of ADMIN_PAGES) {
      await page.goto(path);
      await settled(page);
      const r = await overflowReport(page);
      if (r.scrollWidth > r.innerWidth + 1) problems.push(`${path}: scrollWidth ${r.scrollWidth} > ${r.innerWidth} :: ${r.offenders.join(' | ')}`);
    }
    expect(problems, problems.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('admin is usable at 360px: the navigation opens as a drawer and reaches Orders', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await ctx.newPage();
  await loginAsAdmin(page);
  await page.goto('/admin');
  await expect(page.getByRole('navigation', { name: 'Admin' })).toHaveCount(0); // sidebar is not squeezed into the page
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('dialog', { name: 'Navigation' }).getByRole('link', { name: 'Orders' }).click();
  await expect(page).toHaveURL(/\/admin\/orders/);
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toHaveCount(0);
  await ctx.close();
});
