import { randomUUID } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import { sepForPath } from './sep.ts';
import type { CallStore } from './store.ts';

const MAX_BODY = 8 * 1024;
const UNRECORDED = ['/health', '/_prova/'];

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
    if (UNRECORDED.some((p) => path === p || (p.endsWith('/') && path.startsWith(p)))) return next();

    const started = now();
    let requestBody: string | null = null;
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      const text = await c.req.raw.clone().text();
      requestBody = text.length > MAX_BODY ? `${text.slice(0, MAX_BODY)}…` : text || null;
    }

    await next();

    const url = new URL(c.req.url);
    store.record({
      id: randomUUID(),
      at: started,
      method: c.req.method,
      path,
      query: url.search,
      sep: sepForPath(path),
      status: c.res.status,
      durationMs: Math.max(0, now() - started),
      account: c.get('account') ?? null,
      requestBody,
    });
  };
}
