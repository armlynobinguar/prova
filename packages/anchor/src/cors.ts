import { cors } from 'hono/cors';
import type { MiddlewareHandler } from 'hono';
import type { AnchorEnv } from './app.ts';

/** The endpoints wallets call from a browser. Prova's own API under /_prova is deliberately not here. */
const SEP_PATHS = ['/.well-known/stellar.toml', '/auth', '/sep12', '/sep31', '/sep38'];

/** Whether a path belongs to a SEP, and so must answer any origin. */
export function isSepPath(path: string): boolean {
  return SEP_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
}

/**
 * Lets web pages on any origin call the SEP endpoints, as the SEPs require.
 * /_prova stays same-origin: it holds the call log and controls scenarios, so
 * a page you happen to visit must not be able to read it.
 */
export function allowBrowsers(): MiddlewareHandler<AnchorEnv> {
  const allow = cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    exposeHeaders: ['Retry-After'],
    maxAge: 600,
  });
  return (c, next) => (isSepPath(c.req.path) ? allow(c, next) : next());
}
