// Bundles the dashboard for the browser: the page, its styles, fonts and one ES module.
//   node build.mjs             dist/, which `prova dashboard` serves
//   node build.mjs --at <dir>  <dir>/runs, for a site that has it at /runs (useprova.dev)
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const flag = process.argv.indexOf('--at');
const site = flag === -1 ? null : process.argv[flag + 1];
if (flag !== -1 && !site) throw new Error('--at needs a folder, e.g. --at ../../dist-site');
const out = site ? join(resolve(site), 'runs') : join(here, 'dist');

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'fonts'), { recursive: true });
cpSync(join(here, 'public'), out, { recursive: true });
// Absolute paths: a static host may answer /runs without its trailing slash.
const page = readFileSync(join(here, 'public', 'index.html'), 'utf8');
writeFileSync(join(out, 'index.html'), page.replaceAll('%BASE%', site ? '/runs/' : '/'));
for (const font of ['newsreader', 'geist', 'geist-mono']) {
  const file = require.resolve(`@fontsource-variable/${font}/files/${font}-latin-wght-normal.woff2`);
  cpSync(file, join(out, 'fonts', `${font}.woff2`));
}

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
