// Bundles the dashboard for the browser: the page, its styles, fonts and one ES module.
//   node build.mjs             dist/, which `prova dashboard` serves
//   node build.mjs --at <dir>  <dir>/runs, for a site that has it at /runs (useprova.dev)
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyBrand, fillSlots, header, SITE, social } from '@prova/brand/build';

const here = dirname(fileURLToPath(import.meta.url));
const flag = process.argv.indexOf('--at');
const site = flag === -1 ? null : process.argv[flag + 1];
if (flag !== -1 && !site) throw new Error('--at needs a folder, e.g. --at ../../dist-site');
const out = site ? join(resolve(site), 'runs') : join(here, 'dist');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(here, 'public'), out, { recursive: true });
copyBrand(out);
const page = readFileSync(join(here, 'public', 'index.html'), 'utf8');
writeFileSync(
  join(out, 'index.html'),
  fillSlots(page, {
    // Absolute paths: a static host may answer /runs without its trailing slash.
    BASE: site ? '/runs/' : '/',
    // The dashboard on your machine isn't a page to find or share.
    SOCIAL: site
      ? social({
          path: '/runs',
          title: 'Sample runs · Prova',
          description:
            'Real runs of an app that gets two of 14 scenarios wrong: each verdict, and every call behind it.',
        })
      : '',
    HEADER: site
      ? header({ site: '', current: 'runs', runs: { href: '#/', label: 'Sample runs' } })
      : header({
          site: SITE,
          current: 'runs',
          runs: { href: '#/', label: 'Your runs' },
          home: { href: '#/', label: 'Prova, all runs' },
        }),
  }),
);

await build({
  absWorkingDir: here,
  entryPoints: ['src/main.ts'],
  outfile: join(out, 'app.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  legalComments: 'none',
  logLevel: 'info',
});
console.log(`dashboard built into ${out}`);
