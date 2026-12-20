// A bare static file server for browser tests: serves a folder the way Vercel does (folders answer with
// their index.html). Given vercel.json, it sends the headers in it too, so a policy that would break a page
// of the site breaks its test first. Usage: node e2e/serve-static.mjs <dir> <port> [vercel.json]
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

const [dir, port, config] = process.argv.slice(2);
if (!dir || !port) throw new Error('usage: serve-static.mjs <dir> <port> [vercel.json]');
const root = normalize(dir);
const { headers: rules } = config ? JSON.parse(await readFile(config, 'utf8')) : { headers: [] };
/** The headers vercel.json gives a path. Its sources here are plain regular expressions. */
const headersFor = (path) =>
  rules.filter((r) => new RegExp(`^${r.source}$`).test(path)).flatMap((r) => r.headers);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.map': 'application/json',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
};

createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  for (const { key, value } of headersFor(path)) res.setHeader(key, value);
  if (path.endsWith('/')) path += 'index.html';
  else if (!extname(path)) path += '/index.html';
  const file = normalize(join(root, path));
  if (!file.startsWith(root + sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    // As Vercel does: the site's own 404.html, when it has one.
    const lost = await readFile(join(root, '404.html')).catch(() => 'Not found');
    res.writeHead(404, { 'content-type': TYPES['.html'] }).end(lost);
  }
}).listen(Number(port), () => console.log(`serving ${root} on ${port}`));
