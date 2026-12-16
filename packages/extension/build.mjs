// Builds the extension into dist/: load it in Chrome with "Load unpacked", or zip it for the store.
//   node build.mjs          the real thing: it starts with access to no site at all
//   node build.mjs --e2e    dist-e2e/, already allowed on localhost, as tests can't click Chrome's prompts
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const e2e = process.argv.includes('--e2e');
const out = join(here, e2e ? 'dist-e2e' : 'dist');

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'fonts'), { recursive: true });
cpSync(join(here, 'public'), out, { recursive: true });
for (const font of ['newsreader', 'geist', 'geist-mono']) {
  const file = require.resolve(`@fontsource-variable/${font}/files/${font}-latin-wght-normal.woff2`);
  cpSync(file, join(out, 'fonts', `${font}.woff2`));
}

const { version } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
const manifest = { ...JSON.parse(readFileSync(join(here, 'src', 'manifest.json'), 'utf8')), version };
if (e2e) manifest.host_permissions = ['http://localhost/*'];
writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

const common = {
  absWorkingDir: here,
  outdir: out,
  bundle: true,
  platform: 'browser',
  target: 'chrome120',
  // Readable on purpose: people should be able to see what an extension on their pages does.
  minify: false,
  legalComments: 'none',
  logLevel: 'warning',
};
// Only the service worker judges calls, so only it carries the Stellar library, which
// expects Node's Buffer and global.
await build({
  ...common,
  format: 'esm',
  entryPoints: { background: 'src/background/main.ts' },
  inject: [join(here, 'src', 'shims.ts')],
  define: { global: 'globalThis' },
});
await build({
  ...common,
  format: 'esm',
  entryPoints: {
    devtools: 'src/ui/devtools.ts',
    panel: 'src/ui/panel.ts',
    popup: 'src/ui/popup.ts',
    welcome: 'src/ui/welcome.ts',
  },
});
// These run in web pages, as plain scripts that leave no globals behind.
await build({
  ...common,
  format: 'iife',
  entryPoints: { page: 'src/page/main.ts', content: 'src/content/main.ts' },
});
console.log(`extension ${version} built into ${out}`);
