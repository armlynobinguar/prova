// Builds useprova.dev into dist-site/: the landing page from site/, plus the
// playground sandbox at /playground, where a real Prova anchor runs in each
// visitor's tab. Vercel runs this (see vercel.json); locally: pnpm build:site
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-site');

rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'site'), out, { recursive: true });
execFileSync(process.execPath, [join(root, 'packages', 'playground', 'build.mjs'), '--sandbox', out], {
  stdio: 'inherit',
});
console.log(`site built into ${out}`);
