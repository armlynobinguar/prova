import type { MiddlewareHandler } from 'hono';
import type { AnchorEnv } from '../app.ts';
import type { AnchorConfig } from '../config.ts';
import { sepError } from '../errors.ts';
import { readToken } from '../sep10/token.ts';

/**
 * Guards SEP-12, SEP-38 and SEP-31 routes: requires a SEP-10 JWT from this
 * anchor and records its subject on the call.
 */
export function requireAuth(config: AnchorConfig): MiddlewareHandler<AnchorEnv> {
  return async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) return sepError(c, 401, 'Missing SEP-10 token: send Authorization: Bearer <token>');
    const claims = await readToken(config, match[1]!.trim());
    if (!claims) return sepError(c, 401, 'Invalid or expired SEP-10 token');
    c.set('account', claims.sub);
    await next();
  };
}
