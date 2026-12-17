import { expect, test, type Page } from '@playwright/test';
import { area, browse } from './bench.ts';

const log = (page: Page) => page.getByRole('log');
const line = (page: Page) => page.getByRole('textbox', { name: 'Command' });

/** Types a line and waits for it to finish. */
async function type(page: Page, text: string): Promise<void> {
  await line(page).fill(text);
  await line(page).press('Enter');
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeHidden({ timeout: 20_000 });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/playground');
  await page.getByRole('tab', { name: 'Terminal' }).first().click();
  await expect(line(page)).toBeVisible();
});

test('plays the whole transfer, and the rest of the page follows', async ({ page }) => {
  await page.locator('.term-try').getByRole('button', { name: 'run', exact: true }).click();
  await expect(log(page)).toContainText('✓ Watch it complete', { timeout: 30_000 });
  await expect(page.locator('#outcome')).toContainText('completed');
  // Still here, not sent off to the guided run.
  await expect(line(page)).toBeVisible();
  await browse(page, 'History');
  await expect(page.locator('#history')).toContainText('/sep31/transactions');
});

test('sends a request with what it needs, and reads its answer', async ({ page }) => {
  await type(page, 'send quote');
  await expect(log(page)).toContainText('Try: send quote --fill');
  await type(page, 'send quote --fill | jq -r .id');
  await type(page, 'echo "kept $quote_id"');
  await expect(log(page).locator('pre').last()).toHaveText(/^kept [\w-]{8,}$/);
  await browse(page, 'Variables');
  await expect(page.locator('#var-quote_id')).not.toHaveValue('');
});

test('runs a curl pasted over several lines', async ({ page }) => {
  await type(page, 'fill token');
  await line(page).fill(
    `curl -X GET '/sep38/info' \\\n  -H "Authorization: Bearer $TOKEN" | jq '.assets[0]'`,
  );
  await line(page).press('Enter');
  await expect(log(page)).toContainText('"asset":');
  await expect(log(page)).toContainText('GET /sep38/info  200');
});

test('waits for the rest of an open quote, and refuses other servers', async ({ page }) => {
  await type(page, "echo 'one");
  await expect(line(page)).toHaveValue("echo 'one\n");
  await line(page).press('End');
  await type(page, "echo 'one\ntwo'");
  await expect(log(page).locator('pre').last()).toHaveText('one\ntwo');
  await type(page, 'curl https://example.com');
  await expect(log(page)).toContainText('only reaches its own anchor');
});

test('completes with Tab, brings back with the arrows, and stops with Ctrl+C', async ({ page }) => {
  await line(page).fill('sen');
  await line(page).press('Tab');
  await expect(line(page)).toHaveValue('send ');
  await line(page).pressSequentially('quote-r');
  await line(page).press('Tab');
  await expect(line(page)).toHaveValue('send quote-read ');
  await line(page).press('Control+c');
  await expect(line(page)).toHaveValue('');

  await line(page).fill('sleep 50');
  await line(page).press('Enter');
  await line(page).press('Control+c');
  await expect(log(page)).toContainText('Stopped');
  await line(page).press('ArrowUp');
  await expect(line(page)).toHaveValue('sleep 50');
  await line(page).press('ArrowDown');
  await expect(line(page)).toHaveValue('');

  // Nothing typed: Tab moves on, so the keyboard is never stuck.
  await line(page).press('Tab');
  await expect(line(page)).not.toBeFocused();
});

test('writes answers as text, and opens a request for editing', async ({ page }) => {
  await type(page, `echo '<img src=x onerror="document.title=1">'`);
  await expect(log(page)).toContainText('<img src=x');
  await expect(log(page).locator('img')).toHaveCount(0);
  await type(page, 'open price');
  await expect(page.locator('#editor h1')).toHaveText('Ask for a price');
  await area(page, 'Request');
  await page.locator('#tabs').getByRole('tab', { name: 'Terminal' }).click();
  await expect(log(page)).toContainText('open price');
});

test('fits the screen', async ({ page }) => {
  await type(page, 'send toml');
  await type(page, 'help');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await expect(line(page)).toBeInViewport();
});
