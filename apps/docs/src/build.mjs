// Writes useprova.dev/docs: a page for each guide in docs/, and one that lists them.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fillSlots, footer, header, REPO, social } from '@prova/brand/build';
import { readPages } from './pages.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const escape = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The guides by section, with the open one marked. */
function list(pages, current) {
  return [...new Set(pages.map((p) => p.section))]
    .map(
      (section) => `<p class="doc-section">${section}</p>
          <ul>
            ${pages
              .filter((p) => p.section === section)
              .map(
                (p) =>
                  `<li><a href="/docs/${p.slug}"${p === current ? ' aria-current="page"' : ''}>${escape(p.label)}</a></li>`,
              )
              .join('\n            ')}
          </ul>`,
    )
    .join('\n          ');
}

/** What's on this page, for one long enough to need it. */
function contents(page) {
  if (page.headings.length < 3) return '';
  return `<nav class="doc-contents" aria-labelledby="contents-h">
        <p class="doc-section" id="contents-h">On this page</p>
        <ul>
          ${page.headings.map((h) => `<li><a href="#${h.id}">${escape(h.text)}</a></li>`).join('\n          ')}
        </ul>
      </nav>`;
}

function around(pages, page) {
  const at = pages.indexOf(page);
  const link = (p, word, cls) =>
    p
      ? `<a class="${cls}" href="/docs/${p.slug}"><small>${word}</small>${escape(p.label)}</a>`
      : '<span></span>';
  return `<nav class="doc-around" aria-label="Guides before and after">
          ${link(pages[at - 1], 'Before', 'is-before')}
          ${link(pages[at + 1], 'Next', 'is-next')}
        </nav>`;
}

/**
 * @param {{ docs: string, out: string }} o the guides' folder, and the site's
 * @returns the pages written, to list them elsewhere
 */
export function buildDocs({ docs, out }) {
  const pages = readPages(docs);
  const template = readFileSync(join(here, '..', 'public', 'page.html'), 'utf8');
  const write = (slug, title, description, slots) => {
    const dir = join(out, 'docs', slug);
    mkdirSync(dir, { recursive: true });
    const shared = {
      TITLE: escape(title),
      SUMMARY: escape(description),
      SOCIAL: social({ path: slug ? `/docs/${slug}` : '/docs', title, description }),
      HEADER: header({ site: '', current: 'docs' }),
      FOOTER: footer({ site: '' }),
    };
    writeFileSync(join(dir, 'index.html'), fillSlots(template, { ...shared, ...slots }));
  };
  for (const page of pages)
    write(page.slug, `${page.label} · Prova docs`, page.summary, {
      LIST: list(pages, page),
      CONTENTS: contents(page),
      BODY: `${page.html}
        ${around(pages, page)}
        <p class="doc-edit"><a href="${REPO}/blob/main/docs/${page.name}.md">See this guide on GitHub</a></p>`,
    });
  write('', 'Prova docs', 'How to run Prova, put your app through its scenarios and read what it finds.', {
    LIST: list(pages, null),
    CONTENTS: '',
    BODY: `<h1 tabindex="-1">Docs</h1>
        <p>New here? Begin with <a href="/docs/${pages[0].slug}">${escape(pages[0].label)}</a>.</p>
        <ul class="doc-cards">
          ${pages
            .map(
              (p) => `<li><a href="/docs/${p.slug}">${escape(p.label)}</a><p>${escape(p.summary)}</p></li>`,
            )
            .join('\n          ')}
        </ul>`,
  });
  cpSync(join(here, '..', 'public', 'docs.css'), join(out, 'docs', 'docs.css'));
  cpSync(join(docs, 'images'), join(out, 'docs', 'images'), { recursive: true });
  return pages;
}
