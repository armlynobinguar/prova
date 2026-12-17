import { expect, test } from '@playwright/test';

// useprova.dev/runs: the same page over plain files, with nothing behind it to run an app.
test('the landing page leads to sample runs, down to a single call', async ({ page }) => {
  const missing: string[] = [];
  page.on('response', (r) => r.status() >= 400 && missing.push(r.url()));
  await page.goto('/');
  await page.getByRole('link', { name: 'See a test run' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('13 of 14 struck.');
  await expect(page.locator('#place')).toHaveText('Sample, made by a real run');
  await expect(page.getByRole('button', { name: /^R(un all|erun)/ })).toHaveCount(0);

  await page.getByRole('link', { name: 'Run 1', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('JWT expires mid-flow');
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toContainText('Response · 401');
  expect(missing).toEqual([]);
});

test('nothing is wider than the screen', async ({ page }) => {
  await page.goto('/runs');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('struck.');
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  expect(await fits()).toBe(true);
  await page.getByRole('link', { name: 'Run 1', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Scenarios' })).toBeVisible();
  expect(await fits()).toBe(true);
});
