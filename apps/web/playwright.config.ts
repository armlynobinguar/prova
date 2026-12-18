import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests for the dashboard: the live one over an empty folder of runs,
 * and the sample on the built site. Build first: pnpm build:web && pnpm build:site.
 */
const LIVE_PORT = 8095;
const SITE_PORT = 8096;
const HORIZON_PORT = 8097;
const HORIZON_URL = `http://127.0.0.1:${HORIZON_PORT}`;
const LIVE_URL = `http://localhost:${LIVE_PORT}`;
const SITE_URL = `http://localhost:${SITE_PORT}`;
// The live dashboard runs in a folder of its own, so settings and scenarios it saves land there.
process.env.PROVA_E2E_HOME ??= mkdtempSync(join(tmpdir(), 'prova-e2e-'));
// In the environment, so the test workers add runs to the same folder the dashboard reads.
process.env.PROVA_E2E_RUNS ??= join(process.env.PROVA_E2E_HOME, '.prova', 'runs');
const PROVA = join(import.meta.dirname, '..', '..', 'packages', 'runner', 'bin', 'prova.mjs');

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  // One dashboard and one folder of runs, shared by the tests in order.
  workers: 1,
  forbidOnly: !!process.env.CI,
  // The live tests tell one story over one folder, so a retry would start from what the first try left.
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'retain-on-failure',
    // Locally, use the Chrome already installed; CI installs Playwright's Chromium.
    ...(process.env.CI ? {} : { channel: 'chrome' }),
  },
  projects: [
    {
      name: 'live',
      use: { ...devices['Desktop Chrome'], baseURL: LIVE_URL },
      testMatch: /live/,
    },
    { name: 'sample', use: { ...devices['Desktop Chrome'], baseURL: SITE_URL }, testMatch: /sample/ },
    { name: 'sample-phone', use: { ...devices['Pixel 7'], baseURL: SITE_URL }, testMatch: /sample/ },
  ],
  webServer: [
    {
      command: `node e2e/fake-horizon.mjs ${HORIZON_PORT}`,
      url: `${HORIZON_URL}/health`,
      reuseExistingServer: false,
    },
    {
      command: `node "${PROVA}" dashboard --demo --port ${LIVE_PORT} --runs "${process.env.PROVA_E2E_RUNS}"`,
      cwd: process.env.PROVA_E2E_HOME,
      // Stamps go to a fake testnet started below, so the tests need no network.
      env: { PROVA_STAMP_HORIZON_URL: HORIZON_URL, PROVA_STAMP_FRIENDBOT_URL: `${HORIZON_URL}/friendbot` },
      url: `${LIVE_URL}/data/status.json`,
      reuseExistingServer: false,
    },
    {
      command: `node ../../packages/playground/e2e/serve-static.mjs ../../dist-site ${SITE_PORT}`,
      url: `${SITE_URL}/runs/`,
      reuseExistingServer: false,
    },
  ],
});
