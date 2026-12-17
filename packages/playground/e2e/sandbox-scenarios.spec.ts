import { expect, test } from '@playwright/test';
import { area, browse, fillIn, open, send } from './bench.ts';

// On the site, where every tab has an anchor of its own: a scenario changes the anchor for all who use it,
// so on a shared one these would trip up every other test.
const status = '.status-code';

test.beforeEach(async ({ page }) => {
  await page.goto('/playground');
  await expect(page.getByRole('button', { name: 'Run all steps' })).toBeEnabled();
});

test('picks a scenario, sees it fail, and stops it', async ({ page }) => {
  await page.getByRole('button', { name: 'Make it fail' }).click();
  await page.getByRole('button', { name: /^Customer rejected/ }).click();
  await expect(page.locator('#anchor-state')).toContainText('The anchor: Customer rejected');
  await page.getByRole('button', { name: 'Read the sender’s status' }).click();
  await fillIn(page);
  await send(page);
  await expect(page.locator('#answer pre')).toContainText('"status": "REJECTED"');
  await page
    .locator('#answer')
    .getByRole('tab', { name: /^Checks/ })
    .click();
  await expect(page.locator('#answer')).toContainText('REJECTED: stop the transfer');
  await expect(page.locator('#answer')).toContainText(
    'A good app stops the transfer and tells the user why.',
  );

  await page.getByRole('button', { name: 'Stop it' }).click();
  await expect(page.locator('#anchor-state')).toContainText('works as it should');
  await send(page);
  await area(page, 'Response');
  await page.locator('#answer').getByRole('tab', { name: 'Body' }).click();
  await expect(page.locator('#answer pre')).toContainText('"status": "ACCEPTED"');
});

test('signs nothing a wallet should refuse', async ({ page }) => {
  await browse(page, 'Scenarios');
  await page.getByRole('button', { name: /^Wrong network passphrase/ }).click();
  await expect(page.locator('#anchor-state')).toContainText('Wrong network passphrase');
  await open(page, 'Swap it for a token');
  await page.getByRole('button', { name: /Send the 2 requests/ }).click();
  // It stops at the challenge, which is the thing to look at.
  await expect(page.locator('#editor h1')).toHaveText('Ask for a challenge');
  await open(page, 'Swap it for a token');
  await expect(page.locator('.needs')).toContainText('The playground didn’t sign it.');
});

test('the guided run meets the scenario too', async ({ page }) => {
  await page.getByRole('button', { name: 'Make it fail' }).click();
  await page.getByRole('button', { name: /^Anchor 5xx/ }).click();
  await expect(page.locator('#anchor-state')).toContainText('Anchor 5xx');
  await page.getByRole('button', { name: 'Run all steps' }).click();
  await expect(page.locator('#outcome')).toContainText('Stopped at step 6: Open the transaction');
  await page.getByRole('button', { name: 'Open “Open the transaction”' }).click();
  await area(page, 'Response');
  await expect(page.locator(status)).toHaveText('503 Unavailable');
});

test('makes the anchor fail from the terminal, and runs a curl copied for another address', async ({
  page,
}) => {
  await page.locator('#tabs').getByRole('tab', { name: 'Terminal' }).click();
  const line = page.getByRole('textbox', { name: 'Command' });
  const log = page.getByRole('log');
  await line.fill('scenario rejected && send sender-status --fill | jq -r .status; checks');
  await line.press('Enter');
  await expect(log).toContainText('REJECTED');
  await expect(log).toContainText('A good app stops the transfer');
  await expect(page.locator('#anchor-state')).toContainText('The anchor: Customer rejected');
  // Copied code points at a Prova of your own; here it means the one in this tab.
  await line.fill('scenario stop; curl http://localhost:8080/sep31/info');
  await line.press('Enter');
  await expect(log).toContainText('GET /sep31/info  200');
  await expect(page.locator('#anchor-state')).toContainText('works as it should');
});
