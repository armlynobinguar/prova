import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { MemoryCallStore } from '../src/calls/store.ts';
import { mountPlayground } from '../src/playground.ts';
import { testConfig } from './helpers.ts';

function built() {
  const dir = mkdtempSync(join(tmpdir(), 'prova-playground-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Playground</title>');
  writeFileSync(join(dir, 'playground.js'), 'console.log(1)');
  writeFileSync(join(dir, 'terminal.js'), 'console.log(2)');
  writeFileSync(join(dir, 'playground.css'), 'body{}');
  writeFileSync(join(dir, 'secret.txt'), 'nope');
  mkdirSync(join(dir, 'fonts'));
  writeFileSync(join(dir, 'fonts', 'geist.woff2'), 'font');
  writeFileSync(join(dir, 'fonts', 'other.woff2'), 'nope');
  return dir;
}

describe('/playground', () => {
  it('serves the page and its files with the right types', async () => {
    const app = mountPlayground(createApp({ config: testConfig() }), built());
    const page = await app.request('/playground');
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toMatch(/text\/html/);
    expect(await page.text()).toContain('Playground');
    for (const script of ['playground.js', 'terminal.js'])
      expect((await app.request(`/playground/${script}`)).headers.get('content-type')).toMatch(/javascript/);
    expect((await app.request('/playground/playground.css')).headers.get('content-type')).toMatch(
      /text\/css/,
    );
    const font = await app.request('/playground/fonts/geist.woff2');
    expect(font.headers.get('content-type')).toBe('font/woff2');
  });

  it('serves nothing outside its list of files', async () => {
    const app = mountPlayground(createApp({ config: testConfig() }), built());
    expect((await app.request('/playground/secret.txt')).status).toBe(404);
    expect((await app.request('/playground/..%2Fpackage.json')).status).toBe(404);
    expect((await app.request('/playground/fonts/other.woff2')).status).toBe(404);
    expect((await app.request('/playground/fonts/..%2Fsecret.txt')).status).toBe(404);
  });

  it('explains how to build it when it is missing', async () => {
    const app = mountPlayground(createApp({ config: testConfig() }), join(tmpdir(), 'prova-no-such-dir'));
    const res = await app.request('/playground');
    expect(res.status).toBe(503);
    expect(await res.text()).toContain('pnpm --filter @prova/playground build');
  });

  it('sends a browser at the anchor root to the playground', async () => {
    const app = mountPlayground(createApp({ config: testConfig() }), built());
    const res = await app.request('/');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/playground');
  });

  it('is not part of the app unless the server mounts it', async () => {
    const app = createApp({ config: testConfig() });
    expect((await app.request('/playground')).status).toBe(404);
  });

  it('keeps its own requests out of the call log, but not the SEP calls it makes', async () => {
    const calls = new MemoryCallStore();
    const app = mountPlayground(createApp({ config: testConfig(), calls }), built());
    await app.request('/');
    await app.request('/playground');
    await app.request('/playground/playground.js');
    await app.request('/.well-known/stellar.toml');
    expect(calls.list({ limit: 10 }).map((c) => c.path)).toEqual(['/.well-known/stellar.toml']);
  });
});
