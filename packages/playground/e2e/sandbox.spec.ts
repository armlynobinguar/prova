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
  await page.getByRole('treeitem', { name: 'Read stellar.toml' }).click();
  await page.getByRole('tab', { name: 'Copy as' }).click();
  await page.locator('#editor').getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(page.locator('#editor').getByRole('button', { name: 'Copied' })).toBeVisible();
  const curl = await page.evaluate(() => navigator.clipboard.readText());
  expect(curl).toBe("curl -X GET 'http://localhost:8080/.well-known/stellar.toml'");
});

test('leads from one part of the site to the next, saying where you are', async ({ page }) => {
  await page.goto('/playground');
  const nav = page.getByRole('navigation', { name: 'Prova' });
  await expect(nav.getByRole('link', { name: 'Playground' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'Sample runs' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('struck.');
  await expect(nav.getByRole('link', { name: 'Sample runs' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'DevTools' }).click();
  await expect(page).toHaveURL(/\/#devtools$/);
  await expect(page.getByRole('heading', { name: 'Prova for DevTools' })).toBeInViewport();
});

test('the landing page shows a real run, and each verdict opens on its calls', async ({ page }) => {
  await page.goto('/');
  const slip = page.getByRole('complementary', { name: 'A sample run' });
  await expect(slip.getByRole('heading')).toHaveText('12 of 14 struck');
  await expect(slip.getByRole('link')).toHaveCount(14);
  await slip.getByRole('link', { name: /Refused: Duplicate callback/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Duplicate callback');
});

test('a wrong address gets a page with ways on', async ({ page }) => {
  expect((await page.goto('/no-such-page'))?.status()).toBe(404);
  await page.getByRole('link', { name: 'See a test run' }).click();
  await expect(page).toHaveURL(/\/runs/);
});

test('the landing page links to it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Try the playground' }).click();
  await expect(page).toHaveURL(/\/playground/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Walk a SEP-31 transfer');
});
