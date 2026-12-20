import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { deadLinks, linkFrom, readPages } from '../src/pages.mjs';

const docs = fileURLToPath(new URL('../../../docs', import.meta.url));

describe('linkFrom', () => {
  const published = ['RUNNER', 'CI'];
  it('turns a link to a guide into one to its page', () => {
    expect(linkFrom('RUNNER.md', published)).toBe('/docs/runner');
    expect(linkFrom('CI.md#github', published)).toBe('/docs/ci#github');
  });
  it('sends anything else in the repository to GitHub', () => {
    const main = 'https://github.com/armlynobinguar/prova/blob/main';
    expect(linkFrom('RELEASING.md', published)).toBe(`${main}/docs/RELEASING.md`);
    expect(linkFrom('../.env.example', published)).toBe(`${main}/.env.example`);
  });
  it('leaves sections of the page and other sites alone', () => {
    expect(linkFrom('#endpoints', published)).toBe('#endpoints');
    expect(linkFrom('https://hono.dev', published)).toBe('https://hono.dev');
  });
});

describe('the guides', () => {
  const pages = readPages(docs);

  it('each have a title, a summary and a place in the list', () => {
    expect(pages.length).toBeGreaterThan(5);
    for (const p of pages) {
      expect(p.title, p.name).not.toBe('');
      expect(p.summary, p.name).not.toBe('');
      expect(p.label.length, p.name).toBeLessThan(30);
    }
  });

  it('leave out what is for people working on Prova', () => {
    expect(pages.map((p) => p.name)).not.toContain('RELEASING');
  });

  it('say nothing that only makes sense on GitHub', () => {
    for (const p of pages) expect(p.html, p.name).not.toContain('Back to the');
  });

  it('link only to files and sections that are there', () => expect(deadLinks(docs)).toEqual([]));
});
