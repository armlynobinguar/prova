// Builds the package people install, in dist/: the prova command, the library with its types, and the
// pages it serves. dist/ has its own package.json, so it is what gets published and nothing else can be.
//   node build.mjs
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { rollup } from 'rollup';
import { dts } from 'rollup-plugin-dts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const out = join(here, 'dist');
const manifest = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
const external = Object.keys(manifest.dependencies);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const { metafile } = await build({
  absWorkingDir: here,
  entryPoints: ['src/cli.ts', 'src/index.ts'],
  outdir: out,
  bundle: true,
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  format: 'esm',
  platform: 'node',
  target: 'node22',
  external,
  define: { VERSION: JSON.stringify(manifest.version) },
  legalComments: 'none',
  metafile: true,
  logLevel: 'info',
});
chmodSync(join(out, 'cli.js'), 0o755);

const types = await rollup({
  input: join(here, 'src', 'index.ts'),
  external: (id) =>
    external.some((name) => id === name || id.startsWith(`${name}/`)) || id.startsWith('node:'),
  plugins: [dts({ respectExternal: true, tsconfig: join(here, 'tsconfig.json') })],
});
await types.write({ file: join(out, 'index.d.ts'), format: 'es' });

// The pages, as they are served, without the maps back to their source.
const pages = [];
for (const [name, from] of [
  ['playground', join(root, 'packages', 'playground')],
  ['dashboard', join(root, 'apps', 'web')],
]) {
  execFileSync(process.execPath, [join(from, 'build.mjs')], { stdio: 'inherit' });
  const maps = readdirSync(join(from, 'dist')).filter((f) => f.endsWith('.map'));
  pages.push(
    ...maps.flatMap((f) =>
      JSON.parse(readFileSync(join(from, 'dist', f), 'utf8')).sources.map((s) => resolve(from, 'dist', s)),
    ),
  );
  cpSync(join(from, 'dist'), join(out, name), { recursive: true, filter: (f) => !f.endsWith('.map') });
  for (const f of readdirSync(join(out, name)).filter((f) => f.endsWith('.js'))) {
    const file = join(out, name, f);
    writeFileSync(file, readFileSync(file, 'utf8').replace(/\n?\/\/# sourceMappingURL=.*\s*$/, '\n'));
  }
}

/** The folder of the installed package a bundled file came from, or null for our own. */
function packageOf(file) {
  const at = file.replaceAll('\\', '/').lastIndexOf('/node_modules/');
  if (at === -1) return null;
  const parts = file
    .slice(at + '/node_modules/'.length)
    .replaceAll('\\', '/')
    .split('/');
  return file.slice(0, at) + '/node_modules/' + parts.slice(0, parts[0].startsWith('@') ? 2 : 1).join('/');
}
const fonts = createFontDirs();
const used = new Set(
  [...Object.keys(metafile.inputs).map((f) => resolve(here, f)), ...pages]
    .map(packageOf)
    .filter(Boolean)
    .concat(fonts),
);
const notices = new Map();
for (const dir of used) {
  if (!existsSync(join(dir, 'package.json'))) throw new Error(`No package.json in ${dir}`);
  const { name, version, license } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
  const text = file ? readFileSync(join(dir, file), 'utf8').trim() : `Licensed under ${license}.`;
  notices.set(`${name} ${version} (${license})`, text);
}
writeFileSync(
  join(out, 'THIRD_PARTY_LICENSES.txt'),
  `useprova includes code and fonts from these projects.\n\n${[...notices]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, text]) => `${'='.repeat(80)}\n${name}\n${'='.repeat(80)}\n\n${text}\n`)
    .join('\n')}`,
);

function createFontDirs() {
  const brand = join(root, 'packages', 'brand', 'node_modules', '@fontsource-variable');
  return ['newsreader', 'geist', 'geist-mono'].map((font) => join(brand, font));
}

cpSync(join(here, 'README.md'), join(out, 'README.md'));
cpSync(join(root, 'LICENSE'), join(out, 'LICENSE'));
const { name, version, description, license, type, dependencies } = manifest;
const published = {
  name,
  version,
  description,
  keywords: [
    'stellar',
    'sep-31',
    'sep-10',
    'sep-12',
    'sep-38',
    'anchor',
    'mock',
    'testing',
    'remittance',
    'payments',
  ],
  homepage: 'https://useprova.dev',
  bugs: 'https://github.com/armlynobinguar/prova/issues',
  // npm compares this with where a release was built, to vouch for it.
  repository: {
    type: 'git',
    url: 'git+https://github.com/armlynobinguar/prova.git',
    directory: 'packages/useprova',
  },
  license,
  type,
  engines: { node: '>=22' },
  // `npx useprova` runs the one named like the package; once installed, `prova` does the same.
  bin: { useprova: 'cli.js', prova: 'cli.js' },
  exports: { '.': { types: './index.d.ts', default: './index.js' }, './package.json': './package.json' },
  types: './index.d.ts',
  dependencies,
  publishConfig: { access: 'public' },
};
writeFileSync(join(out, 'package.json'), `${JSON.stringify(published, null, 2)}\n`);
console.log(`useprova ${version} built into ${out}, with notices for ${notices.size} projects`);
