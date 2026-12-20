// Bundles the playground for the browser: the page, its styles and one ES module.
//   node build.mjs                 → dist/, which the anchor serves at /playground
//   node build.mjs --sandbox <dir> → <dir>/playground, a static page with its own in-tab anchor (for useprova.dev)
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyBrand, fillSlots, header, SITE, social } from '@prova/brand/build';
import { stellarFromSource } from './stellar.mjs';

/** An anchor serves this file to everyone who opens it, so it stays small. */
const MAX_BYTES = 500_000;

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const sandboxAt = args.includes('--sandbox') ? args[args.indexOf('--sandbox') + 1] : null;
if (args.includes('--sandbox') && !sandboxAt)
  throw new Error('--sandbox needs a folder, e.g. --sandbox ../../dist-site');
const out = sandboxAt ? join(resolve(sandboxAt), 'playground') : join(here, 'dist');
const watch = args.includes('--watch');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(here, 'public'), out, { recursive: true });
copyBrand(out);
const site = sandboxAt ? '' : SITE;
const page = readFileSync(join(here, 'public', 'index.html'), 'utf8');
writeFileSync(
  join(out, 'index.html'),
  fillSlots(page, {
    HEADER: header({
      site,
      current: 'playground',
      place: '<span class="tag">Your anchor, test networks only</span>',
    }),
    SITE: site,
    // Your own anchor's copy isn't a page to find or share.
    SOCIAL: sandboxAt
      ? social({
          path: '/playground',
          title: 'Prova playground · walk a SEP-31 transfer',
          description:
            'Walk a SEP-31 transfer against a mock Stellar anchor in your browser, then edit any request and make the anchor fail the way you choose.',
        })
      : '',
  }),
);

const common = {
  // Resolve the alias below from this package, whichever folder the build runs from.
  absWorkingDir: here,
  outdir: out,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: !watch,
  sourcemap: true,
  legalComments: 'none',
  logLevel: 'info',
};
await build({
  ...common,
  // Same file name either way, so index.html works in both places.
  entryPoints: { playground: join(here, 'src', sandboxAt ? 'sandbox/main.ts' : 'main.ts') },
  // stellar-sdk reaches for Node's Buffer and global; the browser has neither by default.
  inject: [join(here, 'src', 'shims.ts')],
  define: { global: 'globalThis' },
  // The anchor only needs keys, transactions and WebAuth: the SDK's minimal build leaves out the HTTP clients.
  alias: { '@stellar/stellar-sdk': '@stellar/stellar-sdk/minimal' },
  // The sandbox brings the whole SDK anyway, so only the served page is worth trimming.
  plugins: sandboxAt ? [] : [stellarFromSource],
});
// Not part of the page until someone opens the Terminal tab.
await build({ ...common, entryPoints: { terminal: join(here, 'src', 'terminal.ts') } });
const { size } = statSync(join(out, 'playground.js'));
if (!sandboxAt && !watch && size > MAX_BYTES)
  throw new Error(`playground.js is ${size} bytes, over its limit of ${MAX_BYTES}`);
console.log(`playground${sandboxAt ? ' sandbox' : ''} built into ${out}`);
