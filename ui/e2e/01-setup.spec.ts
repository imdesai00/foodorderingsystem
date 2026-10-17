import { expect, test } from '@playwright/test';
import { ADMIN, SETUP_TOKEN } from './api';

test('a fresh install shows the setup wizard, and finishing it opens the storefront', async ({ page }) => {
  await page.goto('/menu');
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByRole('heading', { name: 'Set up your shop' })).toBeVisible();

  await page.getByRole('button', { name: 'Create my shop' }).click();
  await expect(page.getByText('Setup token is required', { exact: false }).first()).toBeVisible();

  await page.getByLabel('Setup token').fill('definitely-the-wrong-token');
  await page.getByLabel('Your name').fill(ADMIN.name);
  await page.getByLabel('Your email').fill(ADMIN.email);
  await page.locator('input[autocomplete="new-password"]').fill(ADMIN.password);
  await page.getByLabel('Business name').fill('Gathered Ladle Kitchen');
  await page.getByRole('button', { name: 'Create my shop' }).click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await expect(page).toHaveURL(/\/setup$/);

  await page.getByLabel('Setup token').fill(SETUP_TOKEN);
  await page.getByRole('button', { name: 'Create my shop' }).click();
  await expect(page).not.toHaveURL(/\/setup$/);
  // the new owner lands in the admin panel, signed in
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();

  await page.goto('/setup');
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto('/');
  await expect(page.getByRole('banner').getByText('Gathered Ladle Kitchen').first()).toBeVisible();
});
