import type { MiddlewareHandler } from 'hono';
import type { AnchorEnv } from '../app.ts';
import type { AnchorConfig } from '../config.ts';
import { sepError } from '../errors.ts';
import { readToken } from '../sep10/token.ts';

export interface RequireAuthOptions {
  /**
   * Status for a missing or refused token. SEP-12 and SEP-31 answer 401, but
   * SEP-38 says 403 ("permission denied"), so its routes ask for that.
   */
  status?: 401 | 403;
  /** The anchor's clock, in ms. Tokens expire by it. Defaults to the machine's. */
  now?: () => number;
}

/**
 * Guards SEP-12, SEP-38 and SEP-31 routes: requires a SEP-10 JWT from this
 * anchor and records its subject on the call.
 */
export function requireAuth(
  config: AnchorConfig,
  options: RequireAuthOptions = {},
): MiddlewareHandler<AnchorEnv> {
  const status = options.status ?? 401;
  const now = options.now ?? Date.now;
  return async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) return sepError(c, status, 'Missing SEP-10 token: send Authorization: Bearer <token>');
    const claims = await readToken(config, match[1]!.trim(), Math.floor(now() / 1000));
    if (!claims) return sepError(c, status, 'Invalid or expired SEP-10 token');
    c.set('account', claims.sub);
    await next();
  };
}
