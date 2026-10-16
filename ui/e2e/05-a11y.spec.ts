import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN_PAGES, STOREFRONT, ensureSeeded, loginAsAdmin, settled } from './pages';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
let dishSlug = '';
test.beforeAll(async () => { ({ dishSlug } = await ensureSeeded()); });

async function violations(page: Page, label: string): Promise<string[]> {
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return r.violations.map((v) => `${label} ${v.id} (${v.impact}): ${v.help} :: ${v.nodes.slice(0, 2).map((n) => `${n.target.join(' ')} [${(n.failureSummary ?? '').split('\n').slice(1).join(' ').replace(/\s+/g, ' ').slice(0, 200)}]`).join(' | ')}`);
}

for (const scheme of ['light', 'dark'] as const) {
  test(`storefront has no WCAG 2.2 AA violations (${scheme} theme, phone width)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
    const page = await ctx.newPage();
    const found: string[] = [];
    for (const path of [...STOREFRONT, `/menu?dish=${dishSlug}`, '/order', '/track/GL-000001?token=nope', '/this-page-does-not-exist']) {
      await page.goto(path);
      await settled(page);
      found.push(...(await violations(page, path)));
    }
    // cart drawer with an item in it
    await page.goto('/menu');
    await page.getByRole('button', { name: /^Add .* to cart$/ }).first().click();
    await page.getByRole('button', { name: /^Open cart/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    found.push(...(await violations(page, 'cart drawer')));
    expect(found, found.join('\n')).toEqual([]);
    await ctx.close();
  });

  test(`admin has no WCAG 2.2 AA violations (${scheme} theme, desktop)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme });
    const page = await ctx.newPage();
    await loginAsAdmin(page);
    const found: string[] = [];
    for (const path of ADMIN_PAGES) {
      await page.goto(path);
      await settled(page);
      found.push(...(await violations(page, path)));
    }
    expect(found, found.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('the design tokens are loaded in both themes (an @import placed after another rule is silently ignored by browsers)', async ({ browser }) => {
  for (const scheme of ['light', 'dark'] as const) {
    const ctx = await browser.newContext({ colorScheme: scheme });
    const page = await ctx.newPage();
    await page.goto('/');
    await settled(page);
    const t = await page.evaluate(() => { const cs = getComputedStyle(document.documentElement); return { text: cs.getPropertyValue('--color-text').trim(), primary: cs.getPropertyValue('--color-primary').trim(), focus: cs.getPropertyValue('--color-focus').trim(), bg: getComputedStyle(document.body).backgroundColor }; });
    expect(t.text, scheme).not.toBe('');
    expect(t.primary, scheme).not.toBe('');
    expect(t.focus, scheme).not.toBe('');
    expect(t.bg, scheme).not.toBe('rgba(0, 0, 0, 0)');
    await ctx.close();
  }
});

test('keyboard users can reach the main content and see where focus is', async ({ page }) => {
  await page.goto('/');
  await settled(page);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  // every interactive element in the header shows a visible focus ring (outline is drawn by the single :focus-visible rule)
  await page.goto('/');
  await settled(page);
  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => { const el = document.activeElement as HTMLElement; const cs = getComputedStyle(el); return { focusVisible: el.matches(':focus-visible'), who: `${el.tagName}.${String(el.className).slice(0, 60)} "${(el.textContent ?? '').trim().slice(0, 30)}"`, width: cs.outlineWidth, style: cs.outlineStyle }; });
  expect(outline.style, `focused element: ${outline.who} focusVisible=${outline.focusVisible}`).not.toBe('none');
  expect(parseFloat(outline.width)).toBeGreaterThanOrEqual(2);
});

test('motion is switched off for people who ask for reduced motion', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto('/');
  await settled(page);
  const animated = await page.evaluate(() => document.getAnimations().filter((a) => a instanceof CSSAnimation && !(a.animationName ?? '').includes('skeleton')).length);
  expect(animated).toBe(0);
  await ctx.close();
});
