import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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
    // In the dashboard's own folder, so the run is signed with the same key as the dashboard's.
    { env: { ...process.env, CI: 'true' }, cwd: process.env.PROVA_E2E_HOME },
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

test('changes a setting, and keeps it', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Anchor settings');
  const save = page.getByRole('button', { name: 'Save' });
  await expect(save).toBeDisabled();
  await page.getByLabel('Quote lifetime').fill('0');
  await save.click();
  await expect(page.getByRole('alert')).toContainText(
    'PROVA_QUOTE_TTL_SECONDS must be a positive whole number',
  );
  await page.getByLabel('Quote lifetime').fill('600');
  await save.click();
  await expect(page.getByText('Saved. The next run uses these.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Quote lifetime')).toHaveValue('600');
  await expect(page.getByText('changed')).toBeVisible();
});

test('runs one scenario from its card, and compares it with the run before', async ({ page }) => {
  await page.goto('/#/scenarios');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('14 scenarios');
  await expect(page.getByRole('region', { name: 'Auth · SEP-10' })).toContainText('auth.jwtTtlSeconds = 60');
  await page.getByRole('button', { name: 'Run JWT expires mid-flow' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('JWT expires mid-flow');
  await expect(page.getByRole('navigation', { name: 'Scenarios' })).toContainText('1 scenario');

  await page.getByRole('link', { name: /^Compare with run/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No verdict changed.');
  await expect(page.getByText('PROVA_QUOTE_TTL_SECONDS: default → 600')).toBeVisible();
  await expect(page.getByRole('row', { name: /JWT expires mid-flow/ })).toContainText('Still refused');
});

test('writes a scenario, runs it, then deletes it', async ({ page }) => {
  await page.goto('/#/scenarios');
  await page.getByRole('link', { name: 'Copy Duplicate callback' }).click();
  await expect(page.getByText('It holds.')).toBeVisible();
  const draft = page.getByLabel('Scenario JSON');
  await expect(draft).toHaveValue(/"checkAs": "sep31.duplicate-callback"/);

  await draft.fill('{ "id": "custom.twice", "code": "S99" }');
  await expect(page.getByText('code must be one of S1, S10, S12, S38, S31')).toBeVisible();
  await draft.fill('{ oops');
  await expect(page.getByText(/^Not JSON/)).toBeVisible();
  await draft.fill(
    JSON.stringify({
      id: 'custom.three-times',
      code: 'S31',
      name: 'Every callback three times',
      does: 'sends each status callback three times',
      expect: 'acts on each status once',
      checkAs: 'sep31.duplicate-callback',
      steps: [],
    }),
  );
  await page.getByRole('button', { name: 'Callbacks twice' }).click();
  await expect(draft).toHaveValue(/"callbackCopies": 2/);
  await expect(page.getByText('It holds.')).toBeVisible();
  await page.getByRole('button', { name: /^Save and run/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Every callback three times');

  await page.getByRole('link', { name: 'Scenarios', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('14 scenarios and 1 of yours');
  await page.getByRole('link', { name: 'Edit Every callback three times' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('14 scenarios');
});

test('checks a callback receiver', async ({ page }) => {
  // A receiver that takes anything: it passes the first two and fails the rest.
  const server = createServer((req, res) => req.resume().on('end', () => res.end('ok')));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  try {
    await page.goto('/#/callbacks');
    await expect(page.locator('#signing-key')).toHaveText(/^G[A-Z2-7]{55}$/);
    await page.getByLabel('Your receiver’s URL').fill(`http://127.0.0.1:${port}/callbacks`);
    await page.getByRole('button', { name: 'Check it' }).click();
    await expect(page.getByRole('heading', { level: 2, name: '2 of 5 struck.' })).toBeVisible();
    await expect(page.getByText('Took it with 200: it should have refused')).toHaveCount(3);
  } finally {
    server.close();
  }
});

test('stamps a signed run on testnet from its page', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Run 2', exact: true }).click();
  await page.getByRole('button', { name: 'Stamp on testnet' }).click();
  const chip = page.getByRole('link', { name: /^Stamped · ledger \d+$/ });
  await expect(chip).toHaveAttribute(
    'href',
    /^https:\/\/stellar\.expert\/explorer\/testnet\/tx\/[0-9a-f]{64}$/,
  );
  await expect(page.getByRole('button', { name: 'Stamp on testnet' })).toHaveCount(0);
  await page
    .getByRole('navigation', { name: 'Where you are' })
    .getByRole('link', { name: 'All runs' })
    .click();
  await expect(page.getByRole('row', { name: /^Run 2 / })).toContainText('· stamped');
});

test('signs every run, and warns about one changed after signing', async ({ page }) => {
  await page.goto('/');
  const first = page.getByRole('row', { name: /^Run 1 / });
  await expect(first).toContainText(/Signed · G[A-Z2-7]{3}…/);

  // Someone turns the first run's refusals into passes by hand.
  const dir = process.env.PROVA_E2E_RUNS!;
  const name = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()[0]!;
  const run = JSON.parse(readFileSync(join(dir, name), 'utf8')) as {
    report: { struck: number; refused: number; results: { verdict: string }[] };
  };
  for (const r of run.report.results) r.verdict = 'struck';
  run.report.struck += run.report.refused;
  run.report.refused = 0;
  writeFileSync(join(dir, name), JSON.stringify(run));

  await expect(first).toContainText('Changed after signing', { timeout: 10_000 });
  await first.getByRole('link').click();
  await expect(page.getByRole('alert')).toContainText('edited after it was signed');
});
