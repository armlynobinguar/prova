// Builds useprova.dev into dist-site/: the landing page from site/, the
// playground sandbox at /playground, where a real Prova anchor runs in each
// visitor's tab, and the dashboard at /runs, over runs of the demo app made here. Vercel runs this (see vercel.json); locally: pnpm build:site
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-site');

rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'site'), out, { recursive: true });
const node = (...args) => execFileSync(process.execPath, args, { stdio: 'inherit' });
node(join(root, 'packages', 'playground', 'build.mjs'), '--sandbox', out);
node(join(root, 'apps', 'web', 'build.mjs'), '--at', out);
const runner = join(root, 'packages', 'runner');
node(
  join(runner, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
  join(runner, 'src', 'scripts', 'sample.ts'),
  join(out, 'runs', 'data'),
);
console.log(`site built into ${out}`);
