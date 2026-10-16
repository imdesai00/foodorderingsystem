import { expect, test, type Browser, type Page } from '@playwright/test';
import { ADMIN, ApiClient } from './api';

async function loginAsAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.locator('input[autocomplete="current-password"]').fill(ADMIN.password);
  await page.getByRole('button', { name: /log in/i }).last().click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** A customer in a brand-new browser context orders two of a dish for pickup and returns the tracking link. */
async function customerOrders(browser: Browser, dish: string): Promise<{ url: string; number: string }> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/menu');
  await page.getByRole('button', { name: `Add ${dish} to cart` }).click();
  await page.getByRole('button', { name: `Add ${dish} to cart` }).click();
  await page.goto('/order');
  await page.getByRole('button', { name: /continue/i }).first().click();
  await page.getByLabel('Full name').fill('Casey Customer');
  await page.getByLabel('Email').fill('casey@guest.test');
  await page.getByLabel('Phone').fill('+1 555 010 0123');
  await page.getByLabel('Date').click();
  await page.getByRole('dialog', { name: 'Choose date' }).locator('[role=gridcell] button:not([disabled])').last().click();
  await page.getByRole('radio', { name: /available|left/ }).first().check();
  await page.getByRole('button', { name: 'Continue to review' }).click();
  await page.getByRole('button', { name: /^Place order/ }).click();
  await expect(page.getByRole('heading', { name: /your order is in/i })).toBeVisible();
  const number = (await page.getByTestId('order-number').textContent())!.trim();
  await page.getByRole('link', { name: 'Track this order' }).click();
  await expect(page.getByRole('heading', { name: 'Track your order' })).toBeVisible();
  const url = page.url();
  await ctx.close();
  return { url, number };
}

test('admin creates a category and a dish, a customer orders it, the admin advances it, availability hides it', async ({ page, browser }) => {
  await loginAsAdmin(page);
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();

  // category
  await page.goto('/admin/taxonomy');
  await page.getByRole('button', { name: 'New category' }).first().click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Name', exact: true }).fill('Soups');
  await page.getByRole('button', { name: 'Save category' }).click();
  await expect(page.getByText('Soups').first()).toBeVisible();

  // dish
  await page.goto('/admin/menu');
  await page.getByRole('button', { name: 'New dish' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'New dish' });
  await drawer.getByRole('textbox', { name: 'Name', exact: true }).fill('Tomato Soup');
  await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('7.50');
  await drawer.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Soups' });
  await drawer.getByRole('textbox', { name: 'Description' }).fill('Roasted tomatoes, basil and cream.');
  await drawer.getByRole('button', { name: 'Save dish' }).click();
  await expect(page.getByRole('button', { name: 'Tomato Soup', exact: true })).toBeVisible();

  // appears on the storefront
  const shop = await browser.newPage();
  await shop.goto('/menu');
  await expect(shop.getByText('Tomato Soup').first()).toBeVisible();

  // customer orders it
  const { url, number } = await customerOrders(browser, 'Tomato Soup');

  // admin sees it and advances it
  await page.goto('/admin/orders');
  await page.getByRole('button', { name: `Open order ${number}` }).first().click();
  await expect(page.getByRole('dialog', { name: `Order ${number}` })).toBeVisible();
  await page.getByRole('button', { name: 'Mark as confirmed' }).click();
  await expect(page.getByRole('button', { name: 'Mark as ready' })).toBeVisible();

  // customer sees the update
  const tracker = await browser.newPage();
  await tracker.goto(url);
  await expect(tracker.getByText('Confirmed').first()).toBeVisible();

  // availability toggle removes it from the storefront
  await page.goto('/admin/menu');
  await page.getByRole('switch', { name: 'Available: Tomato Soup' }).click();
  await expect(page.getByRole('switch', { name: 'Available: Tomato Soup' })).not.toBeChecked();
  await shop.reload();
  await expect(shop.getByText('Tomato Soup')).toHaveCount(0);
});

async function newUser(email: string, role?: 'staff') {
  const pw = 'another-long-passphrase';
  const c = await ApiClient.create();
  const { user } = await c.post<{ user: { id: string } }>('/api/auth/register', { name: role ? 'Sam Staff' : 'Cleo Customer', email, password: pw });
  await c.dispose();
  if (role) {
    const admin = await ApiClient.create();
    await admin.post('/api/auth/login', { email: ADMIN.email, password: ADMIN.password });
    await admin.patch(`/api/admin/users/${user.id}`, { role });
    await admin.dispose();
  }
  return { email, password: pw };
}

async function loginAs(page: Page, who: { email: string; password: string }) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(who.email);
  await page.locator('input[autocomplete="current-password"]').fill(who.password);
  await page.getByRole('button', { name: /log in/i }).last().click();
  await expect(page).not.toHaveURL(/\/login/);
}

test('staff see only the staff screens; customers and signed-out visitors cannot enter', async ({ page, browser }) => {
  const staff = await newUser('sam@kitchen.test', 'staff');
  await loginAs(page, staff);
  await page.goto('/admin');
  const nav = page.getByRole('navigation', { name: 'Admin' });
  await expect(nav.getByRole('link', { name: 'Orders' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Inbox' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Users' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await page.goto('/admin/settings');
  await expect(page.getByText('You do not have access to this page')).toBeVisible();

  const customer = await newUser('cleo@guest.test');
  const ctx = await browser.newContext();
  const p2 = await ctx.newPage();
  await loginAs(p2, customer);
  await p2.goto('/admin/orders');
  await expect(p2.getByText('You do not have access to this page')).toBeVisible();
  await ctx.close();

  const anon = await browser.newPage();
  await anon.goto('/admin/orders');
  await expect(anon).toHaveURL(/\/login/);
});
