import { expect, test, type Page } from '@playwright/test';
import { ApiClient, hours, seedMenu } from './api';

test.beforeAll(async () => {
  const api = await ApiClient.create();
  // 01-setup already created the shop on this database; configure it through the admin API.
  await api.post('/api/auth/login', { email: 'owner@kitchen.test', password: 'correct-horse-battery' });
  await configure(api);
  await seedMenu(api);
  await api.dispose();
});

async function configure(api: ApiClient) {
  await api.patch('/api/admin/settings', {
    weeklyHours: hours(), pickupSlots: { slotLengthMinutes: 30, leadTimeMinutes: 30, daysAhead: 7, capacityPerSlot: 4 }, taxRateBps: 825, pickupMinOrderCents: 1000, ordersOpen: true,
    deliveryZones: [{ name: 'Downtown', postalCodes: ['10001', '10002'], feeCents: 400, minOrderCents: 2000 }],
  });
}

async function addDish(page: Page, name: string) {
  await page.getByRole('button', { name: `Add ${name} to cart` }).click();
}

async function fillContact(page: Page, email: string) {
  await page.getByLabel('Full name').fill('Priya Guest');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Phone').fill('+1 555 010 0199');
}

test('browse the menu, add a dish, check out for pickup, then track as a guest', async ({ page }) => {
  await page.goto('/menu');
  await expect(page.getByRole('heading', { name: 'Our menu' })).toBeVisible();
  await expect(page.getByText('Dal Tadka').first()).toBeVisible();

  await page.getByRole('button', { name: 'Mains' }).click();
  await expect(page.getByText('Jeera Rice')).toHaveCount(0);
  await page.getByPlaceholder('Search dishes').fill('chicken');
  await expect(page.getByText('Butter Chicken').first()).toBeVisible();
  await expect(page.getByText('Dal Tadka')).toHaveCount(0);
  await page.getByPlaceholder('Search dishes').fill('');

  await addDish(page, 'Dal Tadka');
  await addDish(page, 'Dal Tadka');
  await page.getByRole('button', { name: /cart/i }).first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText('Dal Tadka')).toBeVisible();
  await expect(drawer.getByText('$24.00').first()).toBeVisible(); // price comes from the server quote
  await drawer.getByRole('link', { name: /checkout/i }).click();

  await expect(page).toHaveURL(/\/order$/);
  await page.getByRole('button', { name: /continue/i }).first().click();

  await page.getByRole('button', { name: 'Continue to review' }).click();
  await expect(page.getByRole('alert').first()).toBeVisible(); // validation blocks an empty form

  await fillContact(page, 'priya@guest.test');
  await page.getByLabel('Date').click();
  await page.getByRole('dialog', { name: 'Choose date' }).locator('[role=gridcell] button:not([disabled])').last().click();
  await page.getByRole('radio', { name: /available|left/ }).first().check();
  await page.getByRole('button', { name: 'Continue to review' }).click();

  await expect(page.getByRole('region', { name: 'Review' })).toBeVisible();
  await page.getByRole('button', { name: /^Place order/ }).click();

  await expect(page.getByRole('heading', { name: /your order is in/i })).toBeVisible();
  const number = (await page.getByTestId('order-number').textContent())!.trim();
  expect(number).toMatch(/\w+-\w+/);

  await page.getByRole('link', { name: 'Track this order' }).click();
  await expect(page.getByRole('heading', { name: 'Track your order' })).toBeVisible();
  await expect(page.getByText(number).first()).toBeVisible();

  // the same link works in a brand-new browser context: no account, no cookies
  const link = page.url();
  const guest = await page.context().browser()!.newContext();
  const g = await guest.newPage();
  await g.goto(link);
  await expect(g.getByText(number).first()).toBeVisible();
  await g.goto(link.replace(/token=[^&]+/, 'token=forged'));
  await expect(g.getByText('We could not find that order')).toBeVisible();
  await guest.close();
});

test('delivery: an address outside the zones is refused, one inside is accepted', async ({ page }) => {
  await page.goto('/menu');
  await addDish(page, 'Butter Chicken');
  await addDish(page, 'Garlic Naan'); // delivery minimum is $20.00
  await page.goto('/order');
  await page.getByRole('button', { name: /continue/i }).first().click();
  await fillContact(page, 'dev@guest.test');
  await page.getByText('Delivery', { exact: true }).click();

  await page.getByLabel('Postal code').fill('99999');
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: /deliver/i }).first()).toBeVisible();

  await page.getByLabel('Postal code').fill('10001');
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByText('We deliver to Downtown')).toBeVisible();
  await page.getByLabel('Street address').fill('1 Main St');
  await page.getByLabel('City').fill('New York');
  await page.getByRole('button', { name: 'Continue to review' }).click();

  await expect(page.getByRole('region', { name: 'Review' })).toBeVisible();
  await page.getByRole('button', { name: /^Place order/ }).click();
  await expect(page.getByRole('heading', { name: /your order is in/i })).toBeVisible();
  await expect(page.getByText('1 Main St').first()).toBeVisible();
});
