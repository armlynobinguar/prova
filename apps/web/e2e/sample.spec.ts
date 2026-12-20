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

test('shows the scenarios and settings, and what needs your own machine', async ({ page }) => {
  await page.goto('/runs/#/scenarios');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('14 scenarios');
  await expect(page.getByRole('button', { name: /^Run / })).toHaveCount(0);
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByLabel('Token lifetime')).toBeDisabled();
  await page.getByRole('link', { name: 'Editor' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Write scenarios in your dashboard');
  await page.getByRole('link', { name: 'Callbacks' }).click();
  await expect(page.getByText('The checker runs from your dashboard')).toBeVisible();
});

test('compares two sample runs', async ({ page }) => {
  await page.goto('/runs/');
  await page.getByRole('link', { name: 'Run 3', exact: true }).click();
  await page.getByRole('link', { name: 'Compare with run 2' }).click();
  await expect(page.getByRole('navigation', { name: 'Where you are' })).toContainText('run 2 → run 3');
  await page.getByLabel('Earlier run').selectOption({ label: 'Run 1 · 12/14' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('1 fixed, nothing broke.');
});

test('shows the sample runs as signed, down to the report', async ({ page }) => {
  await page.goto('/runs/');
  await expect(page.getByRole('row', { name: /^Run 1 / })).toContainText(/Signed · G/);
  await page.getByRole('link', { name: 'Run 1', exact: true }).click();
  await expect(page.locator('.chip-seal')).toHaveText(/^Signed · G/);
  await page.getByRole('link', { name: 'Open report' }).click();
  await expect(page.getByLabel('Signature')).toContainText('npx useprova verify prova-run-1.json --signer G');
});

test('says what it is waiting for, and what went wrong', async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>((done) => (answer = done));
  await page.route('**/data/runs.json', async (r) => {
    await held;
    await r.abort();
  });
  await page.goto('/runs/');
  await expect(page.getByRole('status')).toHaveText('Reading your runs…');
  answer();
  // Nobody can start this dashboard again from a terminal, so it doesn't say to.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The sample runs didn’t load');
  await page.unroute('**/data/runs.json');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('13 of 14 struck.');
});

test('a run it can’t draw leaves the rest working', async ({ page }) => {
  await page.route('**/data/runs/*.json', (r) => r.fulfill({ json: { id: 'x', number: 1, report: {} } }));
  await page.goto('/runs/');
  await page.getByRole('link', { name: 'Run 1', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Prova couldn’t show this');
  await page.getByRole('link', { name: 'See all runs' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('13 of 14 struck.');
});
