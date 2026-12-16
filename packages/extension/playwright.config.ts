import { randomBytes } from 'node:crypto';
import { Keypair } from '@stellar/stellar-base';
import { defineConfig } from '@playwright/test';

/**
 * Browser tests for the extension: Chromium with the extension loaded, a real
 * Prova anchor, and a page on another port standing in for your app. `pnpm
 * e2e` builds both the test build and, beforehand, needs pnpm build:playground.
 */
export const ANCHOR_PORT = 8093;
export const APP_PORT = 8094;
const ANCHOR_URL = `http://localhost:${ANCHOR_PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  webServer: [
    {
      command: 'node ../anchor/node_modules/tsx/dist/cli.mjs ../anchor/src/server.ts',
      url: `${ANCHOR_URL}/health`,
      reuseExistingServer: false,
      env: {
        PORT: String(ANCHOR_PORT),
        PROVA_PUBLIC_URL: ANCHOR_URL,
        PROVA_SIGNING_SECRET: Keypair.random().secret(),
        PROVA_JWT_SECRET: randomBytes(32).toString('hex'),
        PROVA_DELIVERY_SECONDS: '2',
      },
    },
    {
      command: `node ../playground/e2e/serve-static.mjs e2e/app ${APP_PORT}`,
      url: `http://localhost:${APP_PORT}/`,
      reuseExistingServer: false,
    },
  ],
});
