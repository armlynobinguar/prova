// Bundles the playground for the browser into dist/: the page, its styles and one ES module.
// The anchor serves dist/ at /playground. Run with: pnpm --filter @prova/playground build
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'dist');
const watch = process.argv.includes('--watch');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(here, 'public'), out, { recursive: true });

await build({
  entryPoints: [join(here, 'src', 'main.ts')],
  outfile: join(out, 'playground.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: !watch,
  sourcemap: true,
  legalComments: 'none',
  // stellar-sdk reaches for Node's Buffer and global; the browser has neither by default.
  inject: [join(here, 'src', 'shims.ts')],
  define: { global: 'globalThis' },
  logLevel: 'info',
});
console.log(`playground built into ${out}`);
