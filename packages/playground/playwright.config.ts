import { randomBytes } from 'node:crypto';
import { Keypair } from '@stellar/stellar-base';
import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests for the playground. Playwright starts a real Prova anchor
 * with throwaway keys on its own port, serving the built playground, then
 * drives the page in Chromium. Build first: pnpm build:playground.
 */
const PORT = Number(process.env.PROVA_E2E_PORT ?? 8091);
const URL = `http://localhost:${PORT}`;
// The sandbox: useprova.dev's static build (pnpm build:site), with the anchor running in the tab.
const SITE_PORT = Number(process.env.PROVA_E2E_SITE_PORT ?? 8092);
const SITE_URL = `http://localhost:${SITE_PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: URL,
    trace: 'retain-on-failure',
    // Locally, use the Chrome already installed; CI installs Playwright's Chromium.
    ...(process.env.CI ? {} : { channel: 'chrome' }),
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /sandbox/ },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testIgnore: /sandbox/ },
    { name: 'sandbox', use: { ...devices['Desktop Chrome'], baseURL: SITE_URL }, testMatch: /sandbox/ },
    {
      name: 'sandbox-phone',
      use: { ...devices['Pixel 7'], baseURL: SITE_URL },
      testMatch: /sandbox-scenarios/,
    },
  ],
  webServer: [
    {
      command: 'node ../anchor/node_modules/tsx/dist/cli.mjs ../anchor/src/server.ts',
      url: `${URL}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        PORT: String(PORT),
        PROVA_PUBLIC_URL: URL,
        PROVA_SIGNING_SECRET: Keypair.random().secret(),
        PROVA_JWT_SECRET: randomBytes(32).toString('hex'),
        // A short payout, so the timeline shows pending_receiver before completed.
        PROVA_DELIVERY_SECONDS: '2',
      },
    },
    {
      command: `node e2e/serve-static.mjs ../../dist-site ${SITE_PORT} ../../vercel.json`,
      url: `${SITE_URL}/playground/`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
