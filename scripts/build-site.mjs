// Builds useprova.dev into dist-site/: the landing page from site/, the playground sandbox at /playground,
// where a real Prova anchor runs in each visitor's tab, the guides in docs/ at /docs, and the dashboard at
// /runs, over runs of the demo app made here. The landing page shows the first of those runs as it came
// out. Vercel runs this (see vercel.json); locally: pnpm build:site
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDocs } from '../apps/docs/src/build.mjs';
import { copyBrand, fillSlots, footer, header, SITE, social } from '../packages/brand/build.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-site');

rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'site'), out, { recursive: true });
copyBrand(out);
const node = (...args) => execFileSync(process.execPath, args, { stdio: 'inherit' });
node(join(root, 'packages', 'playground', 'build.mjs'), '--sandbox', out);
node(join(root, 'apps', 'web', 'build.mjs'), '--at', out);
const runner = join(root, 'packages', 'runner');
node(
  join(runner, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
  join(runner, 'src', 'scripts', 'sample.ts'),
  join(out, 'runs', 'data'),
);

const guides = buildDocs({ docs: join(root, 'docs'), out });
const paths = ['/', '/playground', '/runs', '/docs', ...guides.map((g) => `/docs/${g.slug}`)];
writeFileSync(
  join(out, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((p) => `  <url><loc>${SITE}${p}</loc></url>`).join('\n')}
</urlset>
`,
);
// The sample's raw data is for the page that shows it, not for search results.
writeFileSync(
  join(out, 'robots.txt'),
  `User-agent: *\nDisallow: /runs/data/\n\nSitemap: ${SITE}/sitemap.xml\n`,
);

for (const page of ['index.html', '404.html']) {
  const html = readFileSync(join(root, 'site', page), 'utf8');
  writeFileSync(
    join(out, page),
    fillSlots(html, {
      HEADER: header({ site: '' }),
      FOOTER: footer({ site: '' }),
      SOCIAL:
        page === 'index.html'
          ? social({
              path: '/',
              title: 'Prova · Every way an anchor can say no. On demand.',
              description:
                'A mock Stellar anchor you control, for testing SEP-31 integrations before real money moves.',
            })
          : '',
      SLIP: page === 'index.html' ? slip() : '',
    }),
  );
}
console.log(`site built into ${out}`);

/** The demo app's first sample run as the landing page shows it: each scenario, its verdict and a link to the calls. */
function slip() {
  const { runs } = JSON.parse(readFileSync(join(out, 'runs', 'data', 'runs.json'), 'utf8'));
  const run = runs.at(-1);
  const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const rows = run.outcomes.map((o) => {
    const bad = o.verdict === 'refused';
    return `<li${bad ? ' class="is-bad"' : ''}><a href="/runs#/runs/${encodeURIComponent(run.id)}/${encodeURIComponent(o.id)}">
                <span class="pip is-${o.verdict}" role="img" aria-label="${bad ? 'Refused' : 'Struck'}:"></span>
                <b>${esc(o.name)}</b>
                <span class="sep">${esc(o.code.replace(/^S/, 'SEP-'))}</span>${bad ? `\n                <span class="why">${esc(o.reason)}</span>` : ''}
              </a></li>`;
  });
  return `<aside class="slip" aria-label="A sample run">
            <div class="slip-head">
              <h2>${run.struck} of ${run.outcomes.length} struck</h2>
              <p>${esc(run.app)}</p>
            </div>
            <ul>
              ${rows.join('\n              ')}
            </ul>
            <p class="slip-foot">
              Struck: the app did what a good app does. Refused: it didn’t. Pick one to see its calls.
            </p>
          </aside>`;
}
