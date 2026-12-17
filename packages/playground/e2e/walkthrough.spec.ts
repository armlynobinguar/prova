import { expect, test, type Page } from '@playwright/test';
import { area, browse } from './bench.ts';

const states = (page: Page) => page.locator('.step .state');

async function runAll(page: Page) {
  await page.getByRole('button', { name: /Run all steps|Run the rest/ }).click();
  // The last step settles once the walkthrough is over, whichever way it ends.
  await expect(
    page.getByRole('button', { name: 'All steps done' }).or(page.locator('.step.is-failed')),
  ).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/playground');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Walk a SEP-31 transfer');
});

test('walks a whole transfer to completed', async ({ page }) => {
  await runAll(page);
  await expect(states(page)).toHaveText(Array(8).fill('Done'));
  await expect(page.locator('.result').last()).toContainText('completed: the receiver got');
  await expect(page.locator('.timeline')).toContainText('pending_receiver');
  await expect(page.locator('.timeline .is-now')).toHaveText('completed');
  await expect(page.getByRole('button', { name: 'All steps done' })).toBeDisabled();
});

test('signs SEP-10 in the browser and shows the token', async ({ page }) => {
  await page.getByRole('button', { name: 'Run: Discover the anchor' }).click();
  await expect(states(page).nth(0)).toHaveText('Done');
  await page.getByRole('button', { name: 'Run: Log in' }).click();
  await expect(states(page).nth(1)).toHaveText('Done');
  await expect(page.locator('.result').nth(1)).toContainText('Logged in as G');
  await expect(page.locator('#session')).toContainText('eyJ');
});

test('runs steps only in order', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Run: Discover the anchor' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Run: Log in' })).toBeDisabled();
});

test('shows the anchor refusing a short payment', async ({ page }) => {
  await page.getByLabel('The sender pays').selectOption('short');
  await page.getByRole('button', { name: 'Start over with these' }).click();
  await runAll(page);
  const pay = page.locator('.step').nth(6);
  await expect(pay.locator('.state')).toHaveText('Failed');
  await expect(pay.locator('.result')).toContainText('Paid 99.9999999');
  await expect(page.locator('.step').nth(7).locator('.state')).toHaveText('Not run');
});

test('uses what the form says, even if you go straight to running it', async ({ page }) => {
  await page.getByLabel('The sender pays').selectOption('short');
  await runAll(page);
  await expect(page.locator('.step').nth(6).locator('.result')).toContainText('Paid 99.9999999');
  await expect(page.locator('#outcome')).toContainText('Stopped at step 7');
  await page.getByLabel('The sender pays').selectOption('exact');
  await page.getByRole('button', { name: 'Start over', exact: true }).click();
  await runAll(page);
  await expect(page.locator('#outcome')).toContainText('The transfer completed');
});

test('keeps you on the form when the amount is not one', async ({ page }) => {
  await page.getByLabel('Send (USDC)').fill('lots');
  await page.getByRole('button', { name: 'Run all steps' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter a positive amount with at most 7 decimals.');
  await expect(page.getByLabel('Send (USDC)')).toBeFocused();
  await expect(page.locator('.exchange')).toHaveCount(0);
});

test('nothing is wider than the screen', async ({ page }) => {
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  expect(await fits()).toBe(true);
  await runAll(page);
  expect(await fits()).toBe(true);
});

test('skips the quote when the receiver takes USDC', async ({ page }) => {
  await page.getByLabel('Receiver gets').selectOption('usdc');
  await page.getByRole('button', { name: 'Start over with these' }).click();
  await runAll(page);
  await expect(states(page).nth(4)).toHaveText('Skipped');
  await expect(states(page).nth(7)).toHaveText('Done');
});

test('shows each request with its response and a curl', async ({ page }) => {
  await page.getByRole('button', { name: 'Run: Discover the anchor' }).click();
  await browse(page, 'History');
  const exchange = page.locator('.exchange').first();
  await expect(exchange).toContainText('/.well-known/stellar.toml');
  await exchange.click();
  await area(page, 'Response');
  await expect(page.locator('#answer pre')).toContainText('SIGNING_KEY');
  await area(page, 'Request');
  await page.getByRole('tab', { name: 'Copy as' }).click();
  await expect(page.getByLabel('The code')).toHaveText(/^curl -X GET 'http.*\/\.well-known\/stellar\.toml'$/);
  await expect(page.locator('#editor').getByRole('button', { name: 'Copy', exact: true })).toBeVisible();
});

test('refuses an amount that is not one', async ({ page }) => {
  await page.getByLabel('Send (USDC)').fill('lots');
  await page.getByRole('button', { name: 'Start over with these' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter a positive amount with at most 7 decimals.');
});

test('starts over with a new test account', async ({ page }) => {
  await page.getByRole('button', { name: 'Run: Discover the anchor' }).click();
  const before = await page.locator('#session dd').first().textContent();
  await page.getByRole('button', { name: 'Start over', exact: true }).click();
  await expect(page.locator('#session dd').first()).not.toHaveText(before ?? '');
  await expect(page.locator('.exchange')).toHaveCount(0);
});
