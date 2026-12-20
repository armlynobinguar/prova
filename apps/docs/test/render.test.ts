import { describe, expect, it } from 'vitest';
import { render, slugs } from '../src/render.mjs';

describe('slugs', () => {
  it('gives the ids GitHub does', () => {
    const slug = slugs();
    expect(slug('Test your own app')).toBe('test-your-own-app');
    expect(slug('What it can’t do: `npx`, & more')).toBe('what-it-cant-do-npx--more');
    expect(slug('Test your own app')).toBe('test-your-own-app-1');
  });
});

describe('render', () => {
  it('takes the title and the first paragraph, and lists the sections', () => {
    const page = render(
      '# The runner: verdicts\n\n`prova run` gives\na **verdict**.\n\n## Try it\n\n### Deeper\n',
    );
    expect(page.title).toBe('The runner: verdicts');
    expect(page.summary).toBe('prova run gives a verdict.');
    expect(page.headings).toEqual([{ id: 'try-it', text: 'Try it' }]);
    expect(page.html).toContain('<h3 id="deeper">');
  });

  it('keeps code as text, whatever is in it', () => {
    const { html } = render('```ts\nconst a = "<b>" && 1;\n```\n');
    expect(html).toContain('const a = &#34;&#60;b&#62;&#34; &#38;&#38; 1;');
    expect(html).toContain('data-lang="ts"');
  });

  it('sends links and pictures where it is told, in Markdown and in HTML', () => {
    const { html } = render(
      '[a](X.md) ![b](images/b.png)\n\n<img src="images/c.png" alt="c" width="300" />\n',
      {
        link: (href) => `/docs/${href.replace('.md', '').toLowerCase()}`,
        image: (src) => `/docs/${src}`,
      },
    );
    expect(html).toContain('<a href="/docs/x">a</a>');
    expect(html).toContain('src="/docs/images/b.png"');
    expect(html).toContain('src="/docs/images/c.png" alt="c" width="300"');
  });

  it('lets a wide table scroll on its own', () => {
    expect(render('| a |\n| - |\n| 1 |\n').html).toMatch(
      /<div class="table" tabindex="0"><table>[\s\S]*<\/table><\/div>/,
    );
  });
});
