// Which guides are on the site, in what order, and where a link between them leads once they are pages.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { REPO } from '@prova/brand/build';
import { render } from './render.mjs';

/** The order to read them in, once written. A guide in docs/ that isn't here still gets a page, under More. */
const SECTIONS = [
  ['Start here', ['START', 'GUIDE']],
  ['Test your app', ['RUNNER', 'DASHBOARD', 'CI', 'SIGNING', 'STAMPS', 'SEP24-SEP6']],
  ['Test an anchor', ['REVERSE']],
  ['In the browser', ['EXTENSION']],
  ['When something is off', ['TROUBLESHOOTING']],
];
/** For people working on Prova, not with it: links to these go to GitHub. */
const ON_GITHUB = ['RELEASING', 'DEMO'];

const slugOf = (name) => name.toLowerCase();

/** A guide's file name: capitals, with digits and hyphens after the first letter, as in SEP24-SEP6.md. */
const GUIDE = /^([A-Z][A-Z0-9-]*)\.md$/;

/**
 * Where a link written in docs/<name>.md leads from its page: another guide's page, or the file on GitHub.
 * @param {string} href
 * @param {readonly string[]} published names of the guides with a page
 */
export function linkFrom(href, published) {
  if (/^([a-z]+:|#)/i.test(href)) return href;
  const [path = '', hash] = href.split('#');
  const name = GUIDE.exec(path)?.[1];
  const tail = hash ? `#${hash}` : '';
  if (name && published.includes(name)) return `/docs/${slugOf(name)}${tail}`;
  return `${REPO}/blob/main/${posix.normalize(`docs/${path}`)}${tail}`;
}

/** What only makes sense on GitHub: the way back to the README, and a hand-written list of the page's sections. */
function forTheSite(markdown) {
  return markdown
    .replace(/\s*Back to the \[README\]\(\.\.\/README\.md\)\./, '')
    .replace(/\n(?:- \[[^\]]+\]\(#[^)]+\)\n){3,}/, '\n');
}

/** Every guide with a page, in reading order. */
export function readPages(dir) {
  const there = readdirSync(dir)
    .filter((f) => GUIDE.test(f))
    .map((f) => f.slice(0, -'.md'.length));
  const listed = SECTIONS.flatMap(([, names]) => names);
  const more = there.filter((name) => !listed.includes(name) && !ON_GITHUB.includes(name));
  const sections = [...SECTIONS, ['More', more]].map(([label, names]) => [
    label,
    names.filter((name) => there.includes(name)),
  ]);
  const published = sections.flatMap(([, names]) => names);
  return sections.flatMap(([section, names]) =>
    names.map((name) => {
      const page = render(forTheSite(readFileSync(join(dir, `${name}.md`), 'utf8')), {
        link: (href) => linkFrom(href, published),
        image: (src) => (/^https?:/.test(src) ? src : `/docs/${src}`),
      });
      return {
        ...page,
        name,
        section,
        slug: slugOf(name),
        // "The runner: which scenarios does your app handle?" is The runner in a list.
        label: page.title.split(':')[0],
      };
    }),
  );
}

/** Links in docs/ that lead nowhere: a file that isn't there, or a section a guide doesn't have. */
export function deadLinks(dir) {
  const ids = new Map();
  const idsIn = (file) => {
    if (!ids.has(file)) {
      const { html } = render(readFileSync(file, 'utf8'));
      ids.set(file, new Set([...html.matchAll(/<h\d id="([^"]+)"/g)].map((m) => m[1])));
    }
    return ids.get(file);
  };
  const dead = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    const check = (href) => {
      if (/^[a-z]+:/i.test(href)) return href;
      const [path, hash] = href.split('#');
      const file = path ? join(dir, path) : join(dir, f);
      if (!existsSync(file)) dead.push(`${f}: ${href} isn’t there`);
      else if (hash && file.endsWith('.md') && !idsIn(file).has(hash)) dead.push(`${f}: no section ${href}`);
      return href;
    };
    render(readFileSync(join(dir, f), 'utf8'), { link: check, image: check });
  }
  return dead;
}
