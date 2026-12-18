// Installs the built package in a project of its own, outside this repository, and uses it the way
// someone who found it on npm would. Build it first: pnpm build:package
//   node scripts/try-package.mjs [--keep <dir>]   --keep leaves the project in <dir>, for CI to go on with
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'packages', 'useprova', 'dist');
const { version } = JSON.parse(readFileSync(join(dist, 'package.json'), 'utf8'));
const typescript = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).devDependencies.typescript;
const at = process.argv.indexOf('--keep');
const keep = at === -1 ? null : resolve(process.argv[at + 1]);
if (keep) mkdirSync(keep, { recursive: true });
const dir = keep ?? mkdtempSync(join(tmpdir(), 'useprova-'));
const windows = process.platform === 'win32';

/** Runs a command in the project and returns what it wrote. */
function run(command, args, { code = 0, cwd = dir } = {}) {
  const r = spawnSync(command, args, { cwd, encoding: 'utf8', shell: windows });
  assert.equal(r.status, code, `${command} ${args.join(' ')} exited ${r.status}\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}
const step = (text) => console.log(`✓ ${text}`);
const freePort = () =>
  new Promise((done) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address();
      s.close(() => done(port));
    });
  });

/** Starts `prova <args>` and stops it once `check` is done. */
async function serving(args, check) {
  const cli = join(dir, 'node_modules', 'useprova', 'cli.js');
  const port = await freePort();
  const child = spawn(process.execPath, [cli, ...args, '--port', String(port)], { cwd: dir });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  try {
    const url = `http://localhost:${port}`;
    for (let i = 0; ; i++) {
      const up = await fetch(url).then(
        () => true,
        () => false,
      );
      if (up) break;
      assert(i < 100 && child.exitCode === null, `prova ${args.join(' ')} never answered\n${out}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    await check(url);
  } finally {
    const gone = new Promise((r) => child.once('exit', r));
    if (child.exitCode === null && child.kill()) await gone;
  }
}

/** A page and everything it links to must be in the package. */
async function page(url) {
  const res = await fetch(url);
  assert.equal(res.status, 200, url);
  const html = await res.text();
  const files = [...html.matchAll(/(?:src|href)="([^"#:]+\.(?:js|css|svg))"/g)].map(
    (m) => new URL(m[1], res.url),
  );
  assert(files.length >= 3, `${url} links to ${files.length} files`);
  for (const file of files) assert.equal((await fetch(file)).status, 200, String(file));
}

try {
  const packed = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', dir], { cwd: dist }))[0];
  assert(
    !packed.files.some((f) => /\.(map|ts)$/.test(f.path) && f.path !== 'index.d.ts'),
    'only what people need',
  );
  const project = {
    name: 'someones-app',
    private: true,
    type: 'module',
    devDependencies: { useprova: `file:${packed.filename}`, typescript, '@types/node': '24' },
  };
  writeFileSync(join(dir, 'package.json'), JSON.stringify(project, null, 2));
  run('npm', ['install', '--no-audit', '--no-fund']);
  step(`installs: ${(packed.size / 1024).toFixed(0)} KB, ${packed.files.length} files`);

  assert.equal(run('npx', ['useprova', '--version']).trim(), version);
  assert.equal(run('npx', ['prova', '--version']).trim(), version);
  step(`answers as useprova and as prova, version ${version}`);

  const files = ['--html', 'r.html', '--json', 'r.json', '--junit', 'r.xml', '--markdown', 'r.md'];
  run('npx', ['useprova', 'run', '--demo', ...files], { code: 1 });
  const { struck, refused } = JSON.parse(readFileSync(join(dir, 'r.json'), 'utf8'));
  assert.deepEqual([struck, refused], [12, 2]);
  for (const f of files.filter((f) => f.startsWith('r.'))) assert(existsSync(join(dir, f)), f);
  step('runs the demo: 12 struck, 2 refused, and writes every report');

  const { signature } = JSON.parse(readFileSync(join(dir, 'r.json'), 'utf8'));
  assert.match(run('npx', ['useprova', 'verify', 'r.json', '--signer', signature.signer]), /^✓ Signed by G/);
  const report = JSON.parse(readFileSync(join(dir, 'r.json'), 'utf8'));
  writeFileSync(join(dir, 'edited.json'), JSON.stringify({ ...report, refused: 0 }));
  run('npx', ['useprova', 'verify', 'edited.json'], { code: 1 });
  step('signs the report, and finds it changed once edited');

  run('npx', ['useprova', 'init', 'starter.ts']);
  run('npx', ['useprova', 'run', 'starter.ts', '--quiet'], { code: 1 });
  writeFileSync(
    join(dir, 'app.ts'),
    `import { demoApp, runApp, type AppUnderTest, type RunReport } from 'useprova';
const app: AppUnderTest = demoApp();
export const check = async (): Promise<RunReport> => runApp(app, { only: ['sep1.toml'] });
export default app;\n`,
  );
  run('npx', ['useprova', 'run', 'app.ts', '--only', 'sep1.toml', '--quiet']);
  const strict = [
    '--noEmit',
    '--strict',
    '--module',
    'nodenext',
    '--target',
    'es2023',
    '--skipLibCheck',
    'false',
  ];
  const tsc = spawnSync('npx', ['tsc', ...strict, '--types', 'node', 'starter.ts', 'app.ts'], {
    cwd: dir,
    encoding: 'utf8',
    shell: windows,
  });
  // The Stellar SDK's own types don't pass this on their own, so only complaints about anything else count.
  const ours = tsc.stdout
    .split('\n')
    .filter((l) => /error TS/.test(l) && !l.startsWith('node_modules/@stellar/'));
  assert.deepEqual(ours, []);
  assert.match(readFileSync(join(dir, 'node_modules', 'useprova', 'index.d.ts'), 'utf8'), /AppUnderTest/);
  step('runs an app of your own, and its types hold up under strict TypeScript');

  await serving(['anchor'], async (url) => {
    const toml = await (await fetch(`${url}/.well-known/stellar.toml`)).text();
    assert.match(toml, /DIRECT_PAYMENT_SERVER/);
    await page(`${url}/playground`);
  });
  step('serves the mock anchor and its playground');
  await serving(['dashboard'], async (url) => {
    await page(url);
    const { runs } = await (await fetch(`${url}/data/runs.json`)).json();
    assert.equal(runs.length, 3);
  });
  step('serves the dashboard, with the runs just made');
} finally {
  if (!keep) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
