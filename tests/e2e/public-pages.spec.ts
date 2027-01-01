import { test, expect } from '@playwright/test';

test.use({ javaScriptEnabled: false });

test('public information is readable without scripts and links to the existing apps', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => requests.push(request.url()));
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  expect(response?.headers()['cache-control']).toBe('no-store');
  expect(response?.request().redirectedFrom()).toBeNull();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const kiosk = page.getByRole('link', { name: 'Open kiosk' });
  const admin = page.getByRole('link', { name: 'Open Admin' });
  await expect(kiosk).toHaveAttribute('href', '/kiosk/');
  await expect(admin).toHaveAttribute('href', '/admin/');
  for (const [width, colorScheme] of [[320, 'dark'], [951, 'light']] as const) {
    await page.setViewportSize({ width, height: 720 });
    await page.emulateMedia({ colorScheme });
    await expect(kiosk).toBeVisible();
    await expect(admin).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole('link', { name: 'Privacy and security' }).click();
    await expect(page).toHaveURL(/\/privacy\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole('link', { name: 'STARK home' }).first().click();
    await expect(page.getByRole('link', { name: 'Open kiosk' })).toBeVisible();
  }
  // No participant API or cross-origin assets are necessary, and the static
  // information pages never request a script or register a service worker.
  expect(requests.length).toBeGreaterThan(0);
  for (const request of requests) {
    const url = new URL(request);
    expect(url.origin).toBe(new URL(page.url()).origin);
    expect(url.pathname).toMatch(/^\/(?:privacy\/|public\/(?:brand\.css|layout\.css|favicon\.png))?$/);
  }
  await kiosk.click();
  await expect(page).toHaveURL(/\/kiosk\/$/);
  await page.goto('/');
  await admin.click();
  await expect(page).toHaveURL(/\/admin\/$/);
});
