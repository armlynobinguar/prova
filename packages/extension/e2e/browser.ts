import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, test as base, type BrowserContext, type Page } from '@playwright/test';
import { ANCHOR_PORT, APP_PORT } from '../playwright.config.ts';

export const ANCHOR_URL = `http://localhost:${ANCHOR_PORT}`;
export const APP_URL = `http://localhost:${APP_PORT}/`;

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist-e2e');

interface Extension {
  /** The extension's origin: chrome-extension://… */
  url: string;
  /** Opens the panel or popup as a page, for the tab `page` is in. */
  open: (file: 'panel' | 'popup', page: Page) => Promise<Page>;
}

/** Every test gets a fresh browser with the extension installed and pointed at the test anchor. */
export const test = base.extend<{ context: BrowserContext; extension: Extension; page: Page }>({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      // Branded Chrome no longer loads unpacked extensions from the command line; Chromium does.
      channel: 'chromium',
      args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
      viewport: { width: 1200, height: 800 },
    });
    await use(context);
    await context.close();
  },
  extension: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const url = `chrome-extension://${new URL(worker.url()).host}`;
    // Ready once the page scripts are registered; a page opened sooner would run without them.
    await worker.evaluate(async (anchorUrl) => {
      await chrome.storage.local.set({ anchorUrl });
      while ((await chrome.scripting.getRegisteredContentScripts()).length < 2)
        await new Promise((r) => setTimeout(r, 50));
    }, ANCHOR_URL);
    await use({
      url,
      open: async (file, page) => {
        const tabUrl = page.url();
        const tabId = await worker.evaluate(
          async (wanted) => (await chrome.tabs.query({})).find((t) => t.url === wanted)?.id,
          tabUrl,
        );
        const opened = await context.newPage();
        if (file === 'popup') await opened.setViewportSize({ width: 360, height: 580 });
        await opened.goto(`${url}/${file}.html?tab=${tabId}`);
        return opened;
      },
    });
  },
  page: async ({ context, extension: _ready }, use) => {
    await use(await context.newPage());
  },
});

export { expect } from '@playwright/test';
