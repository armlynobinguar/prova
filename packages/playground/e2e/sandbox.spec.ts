import { expect, test } from '@playwright/test';

// useprova.dev/playground: no anchor behind the site, so the page runs one in the tab.
test('walks a whole transfer against the anchor running in the tab', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(new URL(r.url()).pathname));

  await page.goto('/playground');
  await expect(page.locator('.tag')).toContainText('running in this tab');
  await page.getByRole('button', { name: 'Run all steps' }).click();
  await expect(page.getByRole('button', { name: 'All steps done' })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.step .state')).toHaveText(Array(8).fill('Done'));
  await expect(page.locator('.timeline .is-now')).toHaveText('completed');

  // Every SEP call stayed in the browser: the network only ever saw the static files.
  expect(requests.filter((p) => /^\/(sep|auth|\.well-known|_prova)/.test(p))).toEqual([]);
});

test('points curls at a Prova of your own', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/playground');
  await page.getByRole('button', { name: 'Run: Discover the anchor' }).click();
  const exchange = page.locator('.exchange').first();
  await exchange.locator('summary').click();
  await exchange.getByRole('button', { name: 'Copy curl' }).click();
  await expect(exchange.getByRole('button', { name: 'Copied' })).toBeVisible();
  const curl = await page.evaluate(() => navigator.clipboard.readText());
  expect(curl).toBe("curl -X GET 'http://localhost:8080/.well-known/stellar.toml'");
});

test('the landing page links to it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Try the playground' }).click();
  await expect(page).toHaveURL(/\/playground/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Walk a SEP-31 transfer');
});
