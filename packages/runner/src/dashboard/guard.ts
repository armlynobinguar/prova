import type { MiddlewareHandler } from 'hono';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/**
 * The dashboard runs your code and shows what your app sent, so only your own
 * browser on this machine gets in. A website you visit can aim requests at
 * localhost: a name of its own that resolves here fails the Host check, and a
 * form or fetch from its pages fails the Origin check.
 */
export function localOnly(): MiddlewareHandler {
  return async (c, next) => {
    const host = c.req.header('host') ?? new URL(c.req.url).host;
    const name = host.replace(/:\d+$/, '');
    if (!LOCAL.has(name)) return c.json({ error: 'The dashboard only answers on localhost' }, 403);
    const origin = c.req.header('origin');
    if (origin !== undefined && hostOf(origin) !== host)
      return c.json({ error: 'Other sites can’t use the dashboard' }, 403);
    await next();
    c.header('x-content-type-options', 'nosniff');
    c.header('referrer-policy', 'no-referrer');
    c.header('cross-origin-resource-policy', 'same-origin');
  };
}
