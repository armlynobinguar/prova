import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

// One story in order: no runs, a first run, its refusals, a rerun, then a run from a terminal.
test.describe.configure({ mode: 'serial' });

test('starts empty, and runs the app against every scenario', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No runs yet');
  await page.getByRole('button', { name: 'Run all scenarios' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('12 of 14 struck.');
  await expect(page.getByRole('row', { name: /^Run 1 / })).toContainText('Refused 12/14');
  await expect(page.getByText('Refused now · 2')).toBeVisible();
  expect(errors).toEqual([]);
});

test('opens a refusal on the call that went wrong', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Open refusals' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('JWT expires mid-flow');
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await expect(inspector).toContainText('Response · 401');
  await expect(inspector).toContainText('Got 401 once its token expired and never logged in again');

  const login = page.getByRole('button', { name: /POST \/auth/ });
  await login.click();
  await expect(login).toHaveAttribute('aria-pressed', 'true');
  await expect(login).toBeFocused();
  await expect(inspector).toContainText('[token left out]');
  await expect(inspector).toContainText('Not in the verdict');

  await page.getByRole('link', { name: 'Duplicate callback, refused' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Duplicate callback');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('JWT expires mid-flow');
});

test('reruns only what was refused, and opens the new run', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Run 1', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Scenarios' })).toContainText('14 scenarios');
  await page.getByRole('button', { name: 'Rerun refused' }).click();
  await expect(page.getByRole('navigation', { name: 'Where you are' })).toContainText('run 2');
  await expect(page.getByRole('navigation', { name: 'Scenarios' })).toContainText('2 scenarios');
});

test('opens the report', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Run 1', exact: true }).click();
  await page.getByRole('link', { name: 'Report' }).click();
  await expect(page.getByText('SEP-31 compatibility report')).toBeVisible();
});

test('picks up a run made in a terminal, and filters by where runs came from', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'From CI' }).click();
  await expect(page.getByText('No runs from CI here.')).toBeVisible();
  const bin = join(import.meta.dirname, '../../../packages/runner/bin/prova.mjs');
  execFileSync(
    process.execPath,
    [bin, 'run', '--demo', '--only', 'sep1.toml', '--quiet', '--runs', process.env.PROVA_E2E_RUNS!],
    { env: { ...process.env, CI: 'true' } },
  );
  // Nobody reloaded the page, and the filter is still the one picked.
  await expect(page.getByRole('row', { name: /^Run 3 / })).toContainText('Struck 1/1', { timeout: 10_000 });
  await expect(page.getByRole('row', { name: /^Run 1 / })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'From CI' })).toHaveAttribute('aria-pressed', 'true');
});

test('says so when a run isn’t there, or the dashboard stops answering', async ({ page }) => {
  await page.goto('/#/runs/gone');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No such run');
  await page.route('**/data/**', (r) => r.abort());
  await page.getByRole('link', { name: 'See all runs' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The dashboard isn’t answering');
  await page.unroute('**/data/**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('struck.');
});
