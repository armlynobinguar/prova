// Draws site/og.png, the picture a link to useprova.dev turns into. Run it again after changing the look:
//   node scripts/og-image.mjs      (uses your installed Chrome)
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { copyBrand, LOGO } from '../packages/brand/build.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'packages', 'playground', 'package.json'));
const { chromium } = require('@playwright/test');

// The demo app's verdicts, in the order they run: it is refused the 3rd and the 11th.
const verdicts = Array.from({ length: 14 }, (_, i) => (i === 2 || i === 10 ? ' is-refused' : ''));
const page = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="brand.css">
<style>
  body { display: flex; flex-direction: column; justify-content: space-between; width: 1200px; height: 630px; padding: 56px 72px 60px; }
  .logo { font-size: 40px; gap: 16px; }
  .logo svg { width: 52px; height: 52px; }
  h1 { font-size: 104px; line-height: 1; }
  em { color: var(--coral); font-style: normal; }
  .row { display: flex; align-items: center; gap: 12px; }
  .row .pip { width: 44px; height: 33px; }
  p { color: var(--soft); font-size: 28px; }
</style>
<div class="logo">${LOGO}</div>
<h1>Every way an anchor can&nbsp;say&nbsp;<em>no</em>.<br>On demand.</h1>
<div>
  <div class="row">${verdicts.map((v) => `<span class="pip${v}"></span>`).join('')}</div>
  <p style="margin-top: 22px">A mock Stellar anchor for testing SEP-31 apps · useprova.dev</p>
</div>`;

const dir = mkdtempSync(join(tmpdir(), 'prova-og-'));
copyBrand(dir);
writeFileSync(join(dir, 'index.html'), page);
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await tab.goto(pathToFileURL(join(dir, 'index.html')).href);
  await tab.evaluate(() => globalThis.document.fonts.ready);
  await tab.screenshot({ path: join(root, 'site', 'og.png') });
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
console.log('site/og.png drawn');
