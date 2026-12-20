// Walks useprova.dev from its sitemap and says what is broken: a page or file that isn't there, a link to a
// section nobody wrote, a page without a title or a description, a missing header.
//   node scripts/check-site.mjs                        the site in dist-site/, as built
//   node scripts/check-site.mjs https://useprova.dev   the live one
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const LIVE = 'https://useprova.dev';
const problems = [];
const said = (where, what) => problems.push(`${where}: ${what}`);

/** Serves dist-site on a free port, and returns its address and how to stop it. */
async function serveBuilt() {
  const port = await new Promise((done) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address();
      s.close(() => done(port));
    });
  });
  const script = join(root, 'packages', 'playground', 'e2e', 'serve-static.mjs');
  const child = spawn(
    process.execPath,
    [script, join(root, 'dist-site'), String(port), join(root, 'vercel.json')],
    {
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  await new Promise((ready, failed) => {
    child.stdout.once('data', ready);
    child.once('exit', () => failed(new Error('Nothing to check: run pnpm build:site first')));
  });
  return { base: `http://localhost:${port}`, stop: () => child.kill() };
}

const fetched = new Map();
/** Each address is asked for once, however many pages link to it. */
function get(url) {
  if (!fetched.has(url))
    fetched.set(
      url,
      fetch(url).then(
        async (res) => ({ status: res.status, headers: res.headers, text: await res.text() }),
        (e) => ({ status: 0, headers: new Headers(), text: String(e) }),
      ),
    );
  return fetched.get(url);
}

async function checkPage(base, path) {
  const { status, headers, text } = await get(base + path);
  if (status !== 200) return said(path, `answered ${status || text}`);
  for (const key of ['content-security-policy', 'x-content-type-options'])
    if (!headers.has(key)) said(path, `sent no ${key}`);
  if (!/<title>[^<]+<\/title>/.test(text)) said(path, 'has no title');
  if (!/<meta\s+name="description"\s+content="[^"]+"/.test(text)) said(path, 'has no description');
  if (!text.includes(`<link rel="canonical" href="${LIVE}${path}" />`))
    said(path, 'names another address as its own');

  const links = [
    ...text.matchAll(/\s(?:href|src|content)="((?:\/|(?<=href=")#|https:\/\/useprova\.dev)[^"]*)"/g),
  ].map((m) => m[1]);
  for (const link of new Set(links)) {
    const to = new URL(link.replace(LIVE, '') || '/', base + path);
    const hash = decodeURIComponent(to.hash.slice(1));
    to.hash = '';
    const target = await get(to.href);
    if (target.status !== 200) said(path, `links to ${link}, which answered ${target.status || target.text}`);
    // The dashboard's own routes, #/runs/…, aren't sections.
    else if (hash && !hash.startsWith('/') && !target.text.includes(`id="${hash}"`))
      said(path, `links to ${link}, and there is no such section`);
  }
}

const address = process.argv[2]?.replace(/\/$/, '');
const { base, stop } = address ? { base: address, stop: () => {} } : await serveBuilt();
try {
  const sitemap = await get(`${base}/sitemap.xml`);
  const paths = [...sitemap.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  if (paths.length === 0) said('/sitemap.xml', `lists no pages (answered ${sitemap.status})`);
  for (const path of paths) await checkPage(base, path);
  const lost = await get(`${base}/no-such-page`);
  if (lost.status !== 404) said('/no-such-page', `answered ${lost.status}, not 404`);
  const sample = await get(`${base}/runs/data/runs.json`);
  const runs = sample.status === 200 ? JSON.parse(sample.text).runs : [];
  if (runs.length === 0) said('/runs', 'has no sample runs');
  console.log(
    problems.length === 0
      ? `${address ?? 'dist-site'}: ${paths.length} pages, ${fetched.size} addresses, nothing broken`
      : problems.map((p) => `✗ ${p}`).join('\n'),
  );
} finally {
  stop();
}
process.exitCode = problems.length === 0 ? 0 : 1;
