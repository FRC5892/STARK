import { test, expect } from '@playwright/test';

test('kiosk, enrollment and admin shells load independently', async ({ page }) => {
  await page.goto('/kiosk/');
  await expect(page.getByRole('heading', { name: 'Attendance kiosk' })).toBeVisible();
  await expect(page.getByText('Setup required')).toBeVisible();
  await page.goto('/enrollment/');
  await expect(page.getByRole('heading', { name: 'Enrollment unavailable' })).toBeVisible();
  await page.goto('/admin/');
  await expect(page.getByRole('heading', { name: 'Administration unavailable' })).toBeVisible();
});
