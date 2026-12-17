import { uuid } from '../random.ts';
import type { MiddlewareHandler } from 'hono';
import { keepAnswer, keepBody } from './body.ts';
import { sepForPath } from './sep.ts';
import type { CallStore } from './store.ts';

// Prova's own pages and APIs aren't calls your app made, so they stay out of the log.
const UNRECORDED_PATHS = new Set(['/', '/health', '/playground']);
const UNRECORDED_PREFIXES = ['/_prova/', '/playground/'];

export type CallVariables = { account: string | null };

/** Records every call to the anchor, after it has been answered. */
export function recordCalls(
  store: CallStore,
  now: () => number = Date.now,
): MiddlewareHandler<{
  Variables: CallVariables;
}> {
  return async (c, next) => {
    const path = c.req.path;
    if (UNRECORDED_PATHS.has(path) || UNRECORDED_PREFIXES.some((p) => path.startsWith(p))) return next();

    const started = now();
    let requestBody: string | null = null;
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      requestBody = keepBody(await c.req.raw.clone().text());
    }

    await next();

    const url = new URL(c.req.url);
    store.record({
      id: uuid(),
      at: started,
      method: c.req.method,
      path,
      query: url.search,
      sep: sepForPath(path),
      status: c.res.status,
      durationMs: Math.max(0, now() - started),
      account: c.get('account') ?? null,
      requestBody,
      responseBody: keepAnswer(path, await c.res.clone().text()),
    });
  };
}
