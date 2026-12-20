import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toHtml } from '@prova/runner';
import { fillSlots, footer, header, LOGO, social } from '../build.mjs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../brand.css');

/** The colours in a :root block, by name. */
function colours(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
}
const c = colours(css.match(/:root \{[^}]*\}/)![0]);

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('the colours', () => {
  const text = ['paper', 'soft', 'muted', 'lime', 'coral', 'amber'];
  it.each(text.flatMap((t) => ['ink', 'ink-2', 'ink-3'].map((on) => [t, on])))(
    'reads %s on %s at 4.5:1 or better',
    (t, on) => expect(contrast(c[t!]!, c[on!]!)).toBeGreaterThanOrEqual(4.5),
  );
  it.each([
    ['ink', 'lime'],
    ['ink', 'coral'],
    ['lime', 'lime-wash'],
    ['coral', 'coral-wash'],
    ['soft', 'coral-wash'],
  ])('reads %s on %s at 4.5:1 or better', (t, on) =>
    expect(contrast(c[t]!, c[on]!)).toBeGreaterThanOrEqual(4.5),
  );
  it('outlines controls at 3:1 or better', () => {
    expect(contrast(c.edge!, c.ink!)).toBeGreaterThanOrEqual(3);
    expect(contrast(c.edge!, c['ink-2']!)).toBeGreaterThanOrEqual(3);
  });
});

it('the report carries the same logo', () => {
  // It is one file with nothing beside it, so it has its own copy.
  const html = toHtml({
    app: 'x',
    startedAt: '2026-01-01T00:00:00.000Z',
    durationMs: 1,
    struck: 0,
    refused: 0,
    results: [],
  } as unknown as Parameters<typeof toHtml>[0]);
  for (const [shape] of LOGO.matchAll(/<(path|circle|rect)[^>]*>/g)) expect(html).toContain(shape);
});

it('the favicon is the mark in the logo', () => {
  const [yes, no] = [...LOGO.matchAll(/<path[^>]*>/g)].map(([shape]) => shape);
  const favicon = read('../assets/icon.svg');
  expect(favicon).toContain(yes);
  expect(favicon).toContain(no);
});

describe('header', () => {
  it('names the logo and marks the page you are on', () => {
    const html = header({ site: '', current: 'playground' });
    expect(html).toMatch(/<a class="logo" href="\/" aria-label="Prova home"><svg [^>]*aria-label="Prova"/);
    expect(html).toContain('<a href="/playground" aria-current="page">Playground</a>');
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });

  it('links a page served elsewhere back to the site', () => {
    expect(header({ site: 'https://useprova.dev' })).toContain('href="https://useprova.dev/runs"');
  });
});

describe('footer', () => {
  it('links to the code, and stays on the site it is on', () => {
    const html = footer({ site: '' });
    expect(html).toContain('href="/playground"');
    expect(html).toContain('href="https://github.com/armlynobinguar/prova"');
    expect(html).toContain('never holds real funds');
  });
});

it('social gives a page one address, whole links and safe text', () => {
  const html = social({ path: '/docs/ci', title: 'A "b" <c>', description: 'd & e' });
  expect(html).toContain('<link rel="canonical" href="https://useprova.dev/docs/ci" />');
  expect(html).toContain('content="A &#34;b&#34; &#60;c&#62;"');
  expect(html).toContain('content="https://useprova.dev/og.png"');
});

describe('fillSlots', () => {
  it('fills every slot, and says so when one has nothing', () => {
    expect(fillSlots('<p>%A%</p>', { A: 'b' })).toBe('<p>b</p>');
    expect(() => fillSlots('<p>%B%</p>', {})).toThrow('%B%');
  });
});
