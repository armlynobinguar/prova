import type { MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AnchorEnv } from '../app.ts';
import { sepError } from '../errors.ts';
import { inOutage, type FaultRules } from './rules.ts';

export type Sleep = (ms: number) => Promise<void>;

const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Applies the fault rules before any SEP route: waits out the added latency,
 * then answers covered requests with the outage's status and a Retry-After.
 */
export function injectFaults(
  rules: FaultRules,
  now: () => number,
  sleep: Sleep = realSleep,
): MiddlewareHandler<AnchorEnv> {
  return async (c, next) => {
    const path = c.req.path;
    const ours = path.startsWith('/_prova') || path.startsWith('/playground');
    if (!ours && rules.latencyMs > 0) await sleep(rules.latencyMs);
    const at = now();
    const outage = rules.outage;
    if (outage && inOutage(outage, path, at)) {
      c.header('Retry-After', String(Math.max(1, Math.ceil((outage.until - at) / 1000))));
      return sepError(
        c,
        outage.status as ContentfulStatusCode,
        'Prova scenario: the anchor is down for now, try again later',
      );
    }
    await next();
  };
}
