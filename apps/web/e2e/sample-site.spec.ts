import { expect, test } from '@playwright/test';

// The pages around the dashboard at useprova.dev: the landing page and the guides.
test('from the landing page to a guide, and on to the next', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Follow the getting started guide' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Getting started');
  await expect(page).toHaveTitle('Getting started · Prova docs');
  await page.getByRole('link', { name: 'Next Prova guide' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Prova guide');
  await page.goto('/docs/ci');
  await page.getByRole('link', { name: 'Test your own app' }).click();
  await expect(page).toHaveURL(/\/docs\/runner#test-your-own-app$/);
  await expect(page.getByRole('heading', { name: 'Test your own app' })).toBeInViewport();
});

test('copies a command without the comment beside it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // Windows gives back its own line breaks.
  const copied = async () =>
    (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n');
  await page.goto('/');
  await page.getByRole('button', { name: 'Copy' }).first().click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await copied()).toBe('npx useprova init my-app.ts');

  await page.goto('/docs/runner');
  const block = page.locator('.code').filter({ hasText: 'a starter to fill in' });
  await block.hover();
  await block.getByRole('button', { name: 'Copy' }).click();
  await expect.poll(copied).toBe('npx useprova init my-app.ts\nnpx useprova run my-app.ts');
});

test('the list of guides is beside the page, or folded above it on a phone', async ({ page, isMobile }) => {
  await page.goto('/docs/runner');
  const list = page.getByRole('navigation', { name: 'Guides', exact: true });
  if (isMobile) {
    await expect(list).toBeHidden();
    await page.getByText('All guides').click();
  }
  await expect(list.getByRole('link', { name: 'The runner' })).toHaveAttribute('aria-current', 'page');
  await list.getByRole('link', { name: 'Troubleshooting' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Troubleshooting');
});

test('no page is wider than the screen, or breaks its own policy', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  const sitemap = await (await page.request.get('/sitemap.xml')).text();
  const paths = [...sitemap.matchAll(/<loc>([^<]+)</g)].map((m) => new URL(m[1]!).pathname);
  expect(paths.length).toBeGreaterThan(8);
  for (const path of paths) {
    await page.goto(path);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(over, path).toBeLessThanOrEqual(0);
  }
  expect(errors).toEqual([]);
});
