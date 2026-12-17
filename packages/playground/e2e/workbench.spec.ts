import { expect, test } from '@playwright/test';
import { area, browse, fillIn, open, send } from './bench.ts';

const status = '.status-code';

test.beforeEach(async ({ page }) => {
  await page.goto('/playground');
  await expect(page.getByRole('button', { name: 'Run all steps' })).toBeEnabled();
});

test('sends one request and shows what came back', async ({ page }) => {
  await open(page, 'Read stellar.toml');
  await send(page);
  await expect(page.locator(status)).toHaveText('200 OK');
  await expect(page.locator('.answer-head')).toContainText(/\d+ ms/);
  await expect(page.locator('.answer-head')).toContainText(/KB|\d B/);
  await expect(page.locator('#answer pre')).toContainText('SIGNING_KEY');

  const answer = page.locator('#answer');
  await answer.getByRole('tab', { name: 'Headers' }).click();
  await expect(answer).toContainText('content-type');
  await answer.getByRole('tab', { name: /^Checks/ }).click();
  await expect(answer).toContainText('Read WEB_AUTH_ENDPOINT and DIRECT_PAYMENT_SERVER');

  await browse(page, 'Variables');
  await expect(page.getByLabel('kyc_server', { exact: true })).toHaveValue(/\/sep12$/);
});

test('says what is missing, who fills it, and fills it when asked', async ({ page }) => {
  await open(page, 'Open the transaction');
  const needs = page.locator('.needs');
  await expect(needs).toContainText('{{quote_id}} is empty. Get a firm quote fills it.');
  await send(page);
  await expect(page.getByRole('alert').filter({ hasText: 'are empty' })).toBeVisible();
  await browse(page, 'History');
  await expect(page.locator('.exchange')).toHaveCount(0);

  await area(page, 'Request');
  await fillIn(page);
  await send(page);
  await expect(page.locator(status)).toHaveText('201 Created');
  await browse(page, 'History');
  await expect(page.locator('.exchange')).toHaveCount(8);
});

test('edits a request, sees the rule it breaks, and puts it back', async ({ page }) => {
  await open(page, 'Get a firm quote');
  await fillIn(page);
  const body = page.getByLabel('Body, as JSON');
  await body.fill((await body.inputValue()).replace('"context": "sep31",', ''));

  const sections = page.locator('#editor');
  await sections.getByRole('tab', { name: 'Checks 1 broken' }).click();
  await expect(sections).toContainText('context is missing: send sep31');
  await send(page);
  await expect(page.locator(status)).toHaveText('400 Bad request');
  await page.locator('#answer').getByRole('tab', { name: 'Checks 1 broken' }).click();
  await expect(page.locator('#answer')).toContainText('context is missing: send sep31');

  await area(page, 'Request');
  await page.getByRole('button', { name: 'Undo your edits' }).click();
  await send(page);
  await expect(page.locator(status)).toHaveText('201 Created');
});

test('puts the cursor where the JSON goes wrong', async ({ page }) => {
  await open(page, 'Get a firm quote');
  const body = page.getByLabel('Body, as JSON');
  await body.fill('{\n  "context": "sep31"\n  "x": 1\n}');
  await send(page);
  await expect(page.locator('.body-problem')).toHaveText('Line 3, column 3: Expected a comma or }');
  await expect(body).toBeFocused();
  expect(await body.evaluate((el) => (el as HTMLTextAreaElement).selectionStart)).toBe(25);
});

test('the guided run fills the same requests, history and variables', async ({ page }) => {
  await page.getByRole('button', { name: 'Run all steps' }).click();
  await expect(page.locator('#outcome')).toContainText('The transfer completed', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Open “Get a firm quote”' }).click();
  await expect(page.locator('.needs')).toBeHidden();
  await area(page, 'Response');
  await expect(page.locator(status)).toHaveText('201 Created');

  await browse(page, 'Variables');
  await expect(page.getByLabel('token', { exact: true })).toHaveValue(/^eyJ/);
  await browse(page, 'History');
  expect(await page.locator('.exchange').count()).toBeGreaterThan(10);
  await page.getByRole('button', { name: 'Clear history' }).click();
  await expect(page.locator('.exchange')).toHaveCount(0);
});

test('keeps the history and your edits over a reload, but no token', async ({ page }) => {
  await open(page, 'Send the sender’s details');
  await fillIn(page);
  const body = page.getByLabel('Body, as JSON');
  await body.fill((await body.inputValue()).replace('Ana', 'Maria'));
  await send(page);
  await expect(page.locator(status)).toHaveText('202 Accepted');
  const kept = await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }]));
  expect(kept).toContain('Maria');
  expect(kept).not.toMatch(/eyJ[\w-]+\.[\w-]+\.[\w-]{10}/);

  await page.reload();
  await browse(page, 'History');
  await expect(page.locator('.exchange')).toHaveCount(4);
  await open(page, 'Send the sender’s details');
  await expect(page.getByLabel('Body, as JSON')).toHaveValue(/Maria/);
  await expect(page.locator('.needs')).toContainText('{{token}} is empty');
});

test('opens a sent request from the history, to change and send again', async ({ page }) => {
  await open(page, 'Read stellar.toml');
  await send(page);
  await expect(page.locator(status)).toHaveText('200 OK');
  await browse(page, 'History');
  await page.locator('.exchange').first().click();
  const url = page.getByLabel('URL', { exact: true });
  await url.fill((await url.inputValue()).replace('stellar.toml', 'nothing.toml'));
  await send(page);
  await expect(page.locator(status)).toHaveText('404 Not found');
});

test('sends nothing to another server', async ({ page }) => {
  const went: string[] = [];
  page.on('request', (r) => went.push(r.url()));
  await open(page, 'Read stellar.toml');
  await page
    .getByLabel('URL', { exact: true })
    .fill('https://testanchor.stellar.org/.well-known/stellar.toml');
  await send(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Not sent.' })).toContainText(
    'copy the request as cURL',
  );
  expect(went.filter((u) => u.includes('testanchor'))).toEqual([]);
});

test('shows an answer as text, whatever is in it', async ({ page }) => {
  await open(page, 'Send the sender’s details');
  await fillIn(page);
  await page.getByLabel('Body, as JSON').fill('{"type": "<img src=x onerror=alert(1)>"}');
  await send(page);
  await expect(page.locator(status)).toBeVisible();
  await area(page, 'Response');
  await page.locator('#answer').getByRole('tab', { name: 'Body' }).click();
  await expect(page.locator('#answer pre')).toBeVisible();
  await expect(page.locator('main img')).toHaveCount(0);
});

test('nothing is wider than the screen, in any part', async ({ page }) => {
  const fits = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
      0,
    );
  await open(page, 'Open the transaction');
  await fits();
  await fillIn(page);
  await page.getByRole('tab', { name: 'Copy as' }).click();
  await page.getByLabel('TypeScript (fetch)').check();
  await expect(page.getByLabel('The code')).toContainText('await step(');
  await fits();
  await send(page);
  await expect(page.locator(status)).toBeVisible();
  await fits();
  for (const list of ['Requests', 'Scenarios', 'History', 'Variables'] as const) {
    await browse(page, list);
    await fits();
  }
});

test('works from the keyboard alone', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Phones have no keyboard.');
  const tree = page.getByRole('tree');
  await tree.getByRole('treeitem', { name: 'Discover' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('treeitem', { name: 'Read stellar.toml' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#editor h1')).toHaveText('Read stellar.toml');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator(status)).toHaveText('200 OK');

  await page.getByRole('treeitem', { name: 'Read stellar.toml' }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(tree.getByRole('treeitem', { name: 'Discover' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('treeitem', { name: 'Read stellar.toml' })).toBeHidden();

  const tabs = page.getByRole('tablist', { name: 'Open requests' });
  await tabs.getByRole('tab', { name: /Read stellar.toml/ }).focus();
  await page.keyboard.press('ArrowLeft');
  // The terminal loads, but leaves the keyboard in the row.
  await expect(page.getByRole('textbox', { name: 'Command' })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Terminal' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.getByRole('tab', { name: 'Guided run' })).toBeFocused();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Walk a SEP-31 transfer');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Delete');
  await expect(tabs.getByRole('tab')).toHaveCount(2);
  await expect(tabs.getByRole('tab', { name: 'Guided run' })).toBeFocused();
});
