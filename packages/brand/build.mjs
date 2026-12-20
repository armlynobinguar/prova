// What every page's build takes from here: brand.css, its fonts, the icon and the shared header.
import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const ASSETS = join(here, 'assets');
export const SITE = 'https://useprova.dev';
export const REPO = 'https://github.com/armlynobinguar/prova';

/**
 * The mark and the name, inline, so a page needs no path to it. The name is drawn (Archivo, weight 800, width 125),
 * so no page loads a font for one word, and it takes the colour of the text around it.
 */
export const LOGO = readFileSync(join(ASSETS, 'logo.svg'), 'utf8')
  .replace('<svg ', '<svg width="116.48" height="28" ')
  .trim();

/** Copies brand.css, fonts/ and favicon.svg into a page's folder. */
export function copyBrand(out) {
  mkdirSync(join(out, 'fonts'), { recursive: true });
  cpSync(join(here, 'brand.css'), join(out, 'brand.css'));
  for (const font of ['newsreader', 'geist', 'geist-mono']) {
    const file = require.resolve(`@fontsource-variable/${font}/files/${font}-latin-wght-normal.woff2`);
    cpSync(file, join(out, 'fonts', `${font}.woff2`));
  }
  cpSync(join(ASSETS, 'icon.svg'), join(out, 'favicon.svg'));
}

/**
 * The header on every page: the logo, the places to go and a slot for where you are.
 * `site` is '' on useprova.dev, so previews link to themselves, and the full address elsewhere.
 * @param {{ site: string, current?: 'playground' | 'runs' | 'docs', runs?: { href: string, label: string }, home?: { href: string, label: string }, place?: string }} o
 */
export function header({ site, current, runs, home, place = '' }) {
  const link = (id, href, label) =>
    `<a href="${href}"${id === current ? ' aria-current="page"' : ''}>${label}</a>`;
  const at = home ?? { href: `${site}/`, label: 'Prova home' };
  const list = runs ?? { href: `${site}/runs`, label: 'Sample runs' };
  return `<header class="top">
      <div class="top-in">
        <a class="logo" href="${at.href}" aria-label="${at.label}">${LOGO}</a>
        <nav class="nav" aria-label="Prova">
          ${link('playground', `${site}/playground`, 'Playground')}
          ${link('runs', list.href, list.label)}
          ${link('docs', `${site}/docs`, 'Docs')}
          ${link('devtools', `${site}/#devtools`, 'DevTools')}
        </nav>
        <div class="place" id="place">${place}</div>
      </div>
    </header>`;
}

/** The footer of the pages people read: where the code is, and what Prova never does. `site` as for the header. */
export function footer({ site }) {
  return `<footer class="foot">
      <nav aria-label="More">
        <a href="${site}/playground">Playground</a>
        <a href="${site}/runs">Sample runs</a>
        <a href="${site}/docs">Docs</a>
        <a href="${REPO}">GitHub</a>
        <a href="${REPO}/issues">Report a problem</a>
      </nav>
      <p>Open source, MIT. Test networks only: it never holds real funds.</p>
    </footer>`;
}

const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * What search engines and chat apps read from a page of useprova.dev: its one address, and the card its link turns into.
 * @param {{ path: string, title: string, description: string }} o
 */
export function social({ path, title, description }) {
  const url = `${SITE}${path}`;
  return [
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Prova" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${SITE}/og.png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="Prova: every way an anchor can say no, on demand" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join('\n    ');
}

/** Puts values in a page's %NAME% slots. A slot nobody filled is a mistake in the build. */
export function fillSlots(html, values) {
  const filled = html.replace(/%([A-Z]+)%/g, (slot, name) => values[name] ?? slot);
  const left = filled.match(/%[A-Z]+%/);
  if (left) throw new Error(`Nothing for ${left[0]} in the page`);
  return filled;
}
