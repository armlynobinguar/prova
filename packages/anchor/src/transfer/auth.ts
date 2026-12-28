import type { MiddlewareHandler } from 'hono';
import type { AnchorEnv } from '../app.ts';
import type { AnchorConfig } from '../config.ts';
import { readToken } from '../sep10/token.ts';

/**
 * Guards SEP-24 and SEP-6 routes. Both SEPs answer a missing or refused token
 * with 403 and `{ "type": "authentication_required" }`, not SEP-12's 401.
 */
export function requireTransferAuth(config: AnchorConfig, now: () => number): MiddlewareHandler<AnchorEnv> {
  return async (c, next) => {
    const match = /^Bearer\s+(.+)$/i.exec(c.req.header('authorization') ?? '');
    const claims = match ? await readToken(config, match[1]!.trim(), Math.floor(now() / 1000)) : null;
    if (!claims) {
      const error = match
        ? 'Invalid or expired SEP-10 token'
        : 'Missing SEP-10 token: send Authorization: Bearer <token>';
      return c.json({ type: 'authentication_required', error }, 403);
    }
    c.set('account', claims.sub);
    await next();
  };
}
