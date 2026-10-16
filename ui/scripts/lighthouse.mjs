#!/usr/bin/env node
// Lighthouse over the audit stack (node scripts/audit-stack.mjs must be running). Pages that need a session (admin) are audited in a browser
// that has signed in first: Playwright logs in over the DevTools port, then Lighthouse attaches to the same browser without clearing storage.
// Usage: node scripts/lighthouse.mjs [--only=home,menu] [--json=out.json]
import { writeFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import lighthouse from 'lighthouse';
import { launch } from 'chrome-launcher';

const UI = process.env.AUDIT_UI ?? 'http://localhost:4173';
const ADMIN = { email: process.env.AUDIT_ADMIN_EMAIL ?? 'admin@example.test', password: process.env.AUDIT_ADMIN_PASSWORD ?? 'audit-admin-passphrase-1' };
const chromePath = process.env.PW_CHROMIUM ?? '/opt/pw-browsers/chromium';

const PAGES = [
  { id: 'home', url: '/', form: 'mobile' },
  { id: 'menu', url: '/menu', form: 'mobile' },
  { id: 'checkout', url: '/order', form: 'mobile' },
  { id: 'contact', url: '/contact', form: 'mobile' },
  { id: 'login', url: '/login', form: 'mobile' },
  { id: 'admin', url: '/admin', form: 'desktop', auth: true },
  { id: 'admin-orders', url: '/admin/orders', form: 'desktop', auth: true },
];
const only = (process.argv.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean);
const outFile = (process.argv.find((a) => a.startsWith('--json=')) ?? '').slice(7);

const chrome = await launch({ chromePath, chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'lh-'))}`] });
const results = [];
try {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${chrome.port}`);
  const ctx = browser.contexts()[0] ?? (await browser.newContext());
  const page = await ctx.newPage();
  await page.goto(`${UI}/login`);
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.locator('input[autocomplete="current-password"]').fill(ADMIN.password);
  await page.getByRole('button', { name: /log in/i }).last().click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.close();

  for (const p of PAGES.filter((x) => !only.length || only.includes(x.id))) {
    const flags = { port: chrome.port, output: 'json', logLevel: 'error', disableStorageReset: true, onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'], formFactor: p.form };
    const config = p.form === 'desktop'
      ? { extends: 'lighthouse:default', settings: { formFactor: 'desktop', screenEmulation: { mobile: false, width: 1350, height: 940, deviceScaleFactor: 1, disabled: false }, throttlingMethod: 'simulate', throttling: { rttMs: 40, throughputKbps: 10240, cpuSlowdownMultiplier: 1 } } }
      : undefined;
    const r = await lighthouse(`${UI}${p.url}`, flags, config);
    const lhr = r.lhr;
    const score = (c) => Math.round((lhr.categories[c]?.score ?? 0) * 100);
    const failing = Object.values(lhr.audits).filter((a) => a.score !== null && a.score < 0.9 && a.scoreDisplayMode !== 'informative' && a.scoreDisplayMode !== 'notApplicable' && a.scoreDisplayMode !== 'manual');
    results.push({
      id: p.id, form: p.form, performance: score('performance'), accessibility: score('accessibility'), bestPractices: score('best-practices'), seo: score('seo'),
      lcp: Math.round(lhr.audits['largest-contentful-paint']?.numericValue ?? 0), cls: +(lhr.audits['cumulative-layout-shift']?.numericValue ?? 0).toFixed(3),
      tbt: Math.round(lhr.audits['total-blocking-time']?.numericValue ?? 0), fcp: Math.round(lhr.audits['first-contentful-paint']?.numericValue ?? 0),
      failing: failing.map((a) => ({ id: a.id, score: a.score, title: a.title, items: (a.details?.items ?? []).slice(0, 4).map((i) => i.node?.snippet ?? i.url ?? i.label ?? JSON.stringify(i).slice(0, 140)) })),
    });
  }
  await browser.close();
} finally {
  await chrome.kill();
}
console.log(['page', 'form', 'perf', 'a11y', 'bp', 'seo', 'LCP', 'FCP', 'TBT', 'CLS'].join('\t'));
for (const r of results) console.log([r.id, r.form, r.performance, r.accessibility, r.bestPractices, r.seo, r.lcp, r.fcp, r.tbt, r.cls].join('\t'));
for (const r of results) { if (r.failing.length) { console.log(`\n-- ${r.id}`); for (const f of r.failing) console.log(`  ${f.id} (${f.score}) ${f.title}${f.items.length ? '\n     ' + f.items.join('\n     ') : ''}`); } }
if (outFile) writeFileSync(outFile, JSON.stringify(results, null, 2));
