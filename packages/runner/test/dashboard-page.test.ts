import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pageRoutes } from '../src/dashboard/page.ts';

let root: string;
let dir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'prova-page-'));
  dir = join(root, 'dist');
  mkdirSync(join(dir, 'fonts'), { recursive: true });
  writeFileSync(join(dir, 'fonts', 'geist.woff2'), 'font');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('pageRoutes', () => {
  it('serves the page and its files, with no outside scripts allowed', async () => {
    writeFileSync(join(dir, 'index.html'), '<h1>Runs</h1>');
    const page = await pageRoutes(dir).request('/');
    expect(await page.text()).toBe('<h1>Runs</h1>');
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'");
    const font = await pageRoutes(dir).request('/fonts/geist.woff2');
    expect(font.headers.get('content-type')).toBe('font/woff2');
  });

  it('says how to build the page when it isn’t there', async () => {
    const res = await pageRoutes(dir).request('/');
    expect(res.status).toBe(503);
    expect(await res.text()).toContain('pnpm build:web');
  });

  it('serves nothing but the files it knows', async () => {
    writeFileSync(join(root, 'secret.txt'), 'secret');
    writeFileSync(join(dir, 'other.txt'), 'other');
    for (const path of ['/other.txt', '/..%2fsecret.txt', '/constructor', '/app.js'])
      expect((await pageRoutes(dir).request(path)).status).toBe(404);
  });
});
