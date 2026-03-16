import { expect, test } from '@playwright/test';

test('renders command center shell', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Territorish' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Create guest session/i })).toBeVisible();
  await expect(page.getByText('Public queues')).toBeVisible();
});
