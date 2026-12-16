import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');
const manifest = JSON.parse(readFileSync(join(root, 'src', 'manifest.json'), 'utf8')) as {
  permissions: string[];
  host_permissions?: string[];
  content_scripts?: unknown;
  icons: Record<string, string>;
  options_page: string;
  devtools_page: string;
  action: { default_popup: string };
};

describe('the manifest', () => {
  it('asks for no site up front: you allow each one', () => {
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.content_scripts).toBeUndefined();
    expect(manifest.permissions).toEqual(['activeTab', 'scripting', 'storage']);
  });
  it('names files that exist', () => {
    const files = [
      ...Object.values(manifest.icons),
      manifest.options_page,
      manifest.devtools_page,
      manifest.action.default_popup,
    ];
    for (const file of files) expect(existsSync(join(root, 'public', file)), file).toBe(true);
  });
});

it('no page of the extension loads anything from the web', () => {
  for (const page of ['panel', 'popup', 'welcome', 'devtools']) {
    const html = readFileSync(join(root, 'public', `${page}.html`), 'utf8');
    expect(html).not.toMatch(/(src|href)="(https?:)?\/\//);
  }
  expect(readFileSync(join(root, 'public', 'base.css'), 'utf8')).not.toMatch(/url\(['"]?(https?:)?\/\//);
});
