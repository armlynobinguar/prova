import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import type { createApp } from './app.ts';
import type { AnchorEnv } from './app.ts';

/** Where `pnpm --filter @prova/playground build` writes the page, next to this package. */
export const DEFAULT_PLAYGROUND_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'playground',
  'dist',
);

/** The only files served: a fixed list, so no path can reach outside the build. */
const FILES: Record<string, string> = {
  'index.html': 'text/html; charset=utf-8',
  'brand.css': 'text/css; charset=utf-8',
  'playground.css': 'text/css; charset=utf-8',
  'playground.js': 'text/javascript; charset=utf-8',
  'playground.js.map': 'application/json; charset=utf-8',
  'terminal.js': 'text/javascript; charset=utf-8',
  'terminal.js.map': 'application/json; charset=utf-8',
  'favicon.svg': 'image/svg+xml',
  'fonts/geist.woff2': 'font/woff2',
  'fonts/newsreader.woff2': 'font/woff2',
  'fonts/geist-mono.woff2': 'font/woff2',
};

const NOT_BUILT = `<!doctype html><meta charset="utf-8"><title>Prova playground</title>
<body style="font:16px system-ui;background:#0b1716;color:#e9f1ee;padding:40px;max-width:640px">
<h1>The playground isn't built yet</h1>
<p>Build it once, then reload:</p>
<pre style="background:#132624;padding:12px">pnpm --filter @prova/playground build</pre>
<p>The anchor itself is running: its endpoints work without the playground.</p></body>`;

/**
 * Serves the playground at /playground from its build folder. The page calls
 * this same anchor, so it works wherever Prova runs, with no CORS to set up.
 */
export function playgroundRoutes(dir: string = DEFAULT_PLAYGROUND_DIR) {
  const routes = new Hono<AnchorEnv>();

  const serve = async (name: string) => {
    const type = Object.hasOwn(FILES, name) ? FILES[name] : undefined;
    if (!type) return null;
    try {
      return { body: await readFile(join(dir, name)), type };
    } catch {
      return null;
    }
  };

  routes.get('/', async (c) => {
    const page = await serve('index.html');
    if (!page) return c.html(NOT_BUILT, 503);
    return c.body(new Uint8Array(page.body), 200, { 'content-type': page.type, 'cache-control': 'no-cache' });
  });

  routes.get('/:file{(?:fonts/)?[^/]+}', async (c) => {
    const file = await serve(c.req.param('file'));
    if (!file) return c.json({ error: `No playground file ${c.req.param('file')}` }, 404);
    return c.body(new Uint8Array(file.body), 200, { 'content-type': file.type, 'cache-control': 'no-cache' });
  });

  return routes;
}

/**
 * Adds the playground to an anchor app: /playground, and a redirect from the
 * root for a person opening the anchor in a browser. Node only (it reads
 * files), so the server mounts it and the app itself stays runnable anywhere.
 */
export function mountPlayground(app: ReturnType<typeof createApp>, dir: string = DEFAULT_PLAYGROUND_DIR) {
  app.route('/playground', playgroundRoutes(dir));
  app.get('/', (c) => c.redirect('/playground', 302));
  return app;
}
