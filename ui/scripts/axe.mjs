#!/usr/bin/env node
/* global document */
// axe-core (WCAG 2.0/2.1/2.2 A and AA) over the audit stack, both themes, mobile and desktop widths.
// Usage: node scripts/axe.mjs [--admin] [--theme=light|dark] [--width=412]
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const UI = process.env.AUDIT_UI ?? 'http://localhost:4173';
const ADMIN = { email: 'admin@example.test', password: process.env.AUDIT_ADMIN_PASSWORD ?? 'audit-admin-passphrase-1' };
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const STORE = ['/', '/menu', '/services', '/catering', '/contact', '/login', '/register', '/forgot-password', '/order', '/track/GL-000001?token=nope', '/nope'];
const ADMINP = ['/admin', '/admin/orders', '/admin/menu', '/admin/taxonomy', '/admin/media', '/admin/content', '/admin/catering', '/admin/inbox', '/admin/customers', '/admin/users', '/admin/settings', '/admin/audit'];
const themes = args.theme ? [args.theme] : ['light', 'dark'];
const width = Number(args.width ?? 412);

const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM ?? '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
let total = 0;
for (const theme of themes) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
  const page = await ctx.newPage();
  const pages = args.admin ? ADMINP : STORE;
  if (args.admin) {
    await page.goto(`${UI}/login`);
    await page.getByLabel('Email').fill(ADMIN.email);
    await page.locator('input[autocomplete="current-password"]').fill(ADMIN.password);
    await page.getByRole('button', { name: /log in/i }).last().click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  }
  for (const path of pages) {
    await page.goto(UI + path);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    if (path === '/menu') { // also cover the dish dialog and the cart drawer
      await page.getByRole('button', { name: /^Add .* to cart$/ }).first().click();
    }
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    for (const v of r.violations) {
      total++;
      console.log(`[${theme} ${width}px] ${path}  ${v.id} (${v.impact}): ${v.help}`);
      for (const n of v.nodes.slice(0, 3)) console.log(`    ${n.target.join(' ')}  ${(n.failureSummary ?? '').split('\n').slice(1, 3).join(' | ').slice(0, 220)}`);
    }
  }
  await ctx.close();
}
await browser.close();
console.log(total ? `\n${total} violation(s)` : '\nno violations');
process.exit(total ? 1 : 0);
