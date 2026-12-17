import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';

/** Where `pnpm build:web` writes the page. */
export const DEFAULT_PAGE_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  ...['..', '..', '..', '..', 'apps', 'web', 'dist'],
);

/** The only files served: a fixed list, so no path can reach outside the build. */
const FILES: Record<string, string> = {
  'index.html': 'text/html; charset=utf-8',
  'app.css': 'text/css; charset=utf-8',
  'brand.css': 'text/css; charset=utf-8',
  'app.js': 'text/javascript; charset=utf-8',
  'app.js.map': 'application/json; charset=utf-8',
  'favicon.svg': 'image/svg+xml',
  'fonts/geist.woff2': 'font/woff2',
  'fonts/newsreader.woff2': 'font/woff2',
  'fonts/geist-mono.woff2': 'font/woff2',
};

const POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const NOT_BUILT = `<!doctype html><meta charset="utf-8"><title>Prova dashboard</title>
<h1>The dashboard isn't built yet</h1>
<p>Build it once, then reload:</p>
<pre>pnpm build:web</pre>`;

/** Serves the dashboard's built page at the root. */
export function pageRoutes(dir: string = DEFAULT_PAGE_DIR) {
  const routes = new Hono();
  routes.get('/*', async (c) => {
    const name = c.req.path === '/' ? 'index.html' : c.req.path.slice(1);
    const type = Object.hasOwn(FILES, name) ? FILES[name] : undefined;
    if (!type) return c.text('Not found', 404);
    const file = await readFile(join(dir, name)).catch(() => null);
    if (!file) return name === 'index.html' ? c.html(NOT_BUILT, 503) : c.text('Not found', 404);
    return c.body(new Uint8Array(file), 200, {
      'content-type': type,
      'cache-control': 'no-cache',
      'content-security-policy': POLICY,
    });
  });
  return routes;
}
