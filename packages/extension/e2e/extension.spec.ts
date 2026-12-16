import type { Page } from '@playwright/test';
import { ANCHOR_URL, APP_URL, expect, test } from './browser.ts';

async function walk(page: Page): Promise<void> {
  await page.goto(`${ANCHOR_URL}/playground`);
  await page.getByRole('button', { name: 'Run all steps' }).click();
  await expect(
    page.getByRole('button', { name: 'All steps done' }).or(page.locator('.step.is-failed')),
  ).toBeVisible({ timeout: 30_000 });
}

// All tests share one anchor: never leave a scenario running for the next.
test.afterEach(async ({ request }) => {
  await request.delete(`${ANCHOR_URL}/_prova/scenarios/active`);
});

test('records and checks a whole transfer, from toml to completed', async ({ page, extension }) => {
  await walk(page);
  const panel = await extension.open('panel', page);
  await expect(panel.locator('.row').first()).toContainText('/.well-known/stellar.toml');
  await expect(panel.locator('.row').last()).toContainText('SEP-31');
  await expect(panel.locator('.stamp.is-refused')).toHaveCount(0);
  await expect(panel.locator('#record')).toHaveText('Recording SEP calls');

  await panel.locator('.row', { hasText: 'POST' }).first().click();
  await expect(panel.getByRole('heading', { name: 'Challenge signed' })).toBeVisible();
  await expect(panel.locator('.checks')).toContainText('The anchor’s SIGNING_KEY signed it');
});

test('keeps no usable token', async ({ page, context, extension: _extension }) => {
  await walk(page);
  const kept = await context
    .serviceWorkers()[0]!
    .evaluate(async () => JSON.stringify(await chrome.storage.session.get(null)));
  expect(kept).toContain('.[removed]');
  expect(kept).not.toMatch(/eyJ[\w-]+\.[\w-]+\.[\w-]+/);
});

test('puts a wrong payment first, on the badge and in the popup', async ({ page, extension, context }) => {
  await page.goto(`${ANCHOR_URL}/playground`);
  await page.getByLabel('The sender pays').selectOption('short');
  await page.getByRole('button', { name: 'Start over with these' }).click();
  await page.getByRole('button', { name: 'Run all steps' }).click();
  await expect(page.locator('.step.is-failed')).toBeVisible({ timeout: 30_000 });

  const panel = await extension.open('panel', page);
  await expect(panel.getByRole('heading', { name: 'Stellar payment from your app' })).toBeVisible();
  await expect(panel.locator('.checks')).toContainText('Paid 99.9999999, but amount_in is 100');

  const popup = await extension.open('popup', page);
  await expect(popup.getByRole('heading', { level: 1 })).toContainText('1 problem.');
  await expect(popup.locator('.mark.is-refused')).toHaveText(/S31/);
  await expect(popup.locator('.mark.is-struck')).toHaveCount(4);
  const badge = await context.serviceWorkers()[0]!.evaluate(async (url) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
    return chrome.action.getBadgeText({ tabId: tab!.id! });
  }, page.url());
  expect(badge).toBe('1');
});

test('sends a tab to Prova instead of the anchor it asks for', async ({ page, extension }) => {
  await page.goto(APP_URL);
  const popup = await extension.open('popup', page);
  const route = popup.getByRole('switch', { name: 'Send this tab to your Prova anchor' });
  await route.click();
  await expect(route).toHaveAttribute('aria-checked', 'true');

  await page.reload();
  await page.getByRole('button', { name: 'with fetch' }).click();
  await expect(page.locator('#out')).toHaveText(`${ANCHOR_URL}/auth`);
  await page.getByRole('button', { name: 'with XMLHttpRequest' }).click();
  await expect(page.locator('#out')).toHaveText(`xhr ${ANCHOR_URL}/auth`);

  // The app is on another origin, so this also goes through the anchor's CORS.
  await page.getByRole('button', { name: 'without logging in' }).click();
  await expect(page.locator('#out')).toHaveText('quote 403');
  await page.getByRole('button', { name: 'something else' }).click();
  await expect(page.locator('#out')).toHaveText('other 200');

  const panel = await extension.open('panel', page);
  await expect(panel.locator('.row').first()).toContainText('stellar.toml');
  await expect(panel.locator('.checks')).toContainText('No bearer token');
  await expect(panel.locator('.checks')).toContainText('context is missing');
  await expect(panel.locator('#list')).not.toContainText('index.html');
  await panel.locator('.row').first().click();
  await expect(panel.locator('.checks')).toContainText('Prova answered in place of testanchor.stellar.org');
});

test('runs and stops a scenario from the panel', async ({ page, extension, request }) => {
  await page.goto(`${ANCHOR_URL}/playground`);
  const panel = await extension.open('panel', page);
  await panel.getByRole('button', { name: /Run scenario/ }).click();
  await panel.locator('.scenario', { hasText: 'Customer rejected' }).click();
  await expect(panel.getByRole('button', { name: /Running: Customer rejected/ })).toBeVisible();
  const active = async () =>
    ((await (await request.get(`${ANCHOR_URL}/_prova/scenarios/active`)).json()) as { active: unknown })
      .active;
  expect(await active()).toMatchObject({ id: 'sep12.rejected' });

  await walk(page);
  await expect(panel.locator('#list')).toContainText('/sep12/customer');
  await panel.locator('.row', { hasText: '/sep12/customer?' }).first().click();
  await expect(panel.locator('.checks')).toContainText('REJECTED: stop the transfer');

  await panel.getByRole('button', { name: /Running/ }).click();
  await panel.getByRole('button', { name: 'Stop' }).click();
  await expect(panel.getByRole('button', { name: /Run scenario/ })).toBeVisible();
  expect(await active()).toBeNull();
});

test('pauses, goes on and clears', async ({ page, extension }) => {
  await page.goto(`${ANCHOR_URL}/playground`);
  const panel = await extension.open('panel', page);
  const record = panel.locator('#record');
  await record.click();
  await expect(record).toHaveText('Paused');
  await page.getByRole('button', { name: 'Run: Discover the anchor' }).click();
  await expect(page.locator('.result').first()).not.toBeEmpty();
  await expect(panel.locator('.row')).toHaveCount(0);

  await record.click();
  await expect(record).toHaveText('Recording SEP calls');
  await page.getByRole('button', { name: 'Start over', exact: true }).click();
  await page.getByRole('button', { name: 'Run: Discover the anchor' }).click();
  await expect(panel.locator('.row')).toHaveCount(1);
  await panel.getByRole('button', { name: 'Clear' }).click();
  await expect(panel.locator('.row')).toHaveCount(0);
});

test('welcomes you with the three steps and checks the anchor', async ({ page, extension }) => {
  await page.goto(`${extension.url}/welcome.html?site=${encodeURIComponent('https://app.example.com')}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Every SEP call, checked as you click.');
  await expect(page.getByLabel('Or another site')).toHaveValue('https://app.example.com');
  await expect(page.locator('#anchor-said')).toHaveText('Connected: 14 scenarios ready.');
  await expect(page.locator('#sites')).toContainText('http://localhost');
  await page.getByLabel('Or another site').fill('ftp://nope');
  await page.getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(page.locator('#site-said')).toContainText('Enter a web address');
});
