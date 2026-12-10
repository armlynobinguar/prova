import { createHmac, timingSafeEqual } from 'node:crypto';
import { sign } from 'hono/jwt';
import type { AnchorConfig } from '../config.ts';

export interface AuthClaims {
  iss: string;
  /** The account, or "account:memo" when the challenge carried a memo (SEP-10). */
  sub: string;
  iat: number;
  exp: number;
  /** Hash of the challenge transaction, so each challenge maps to one token. */
  jti: string;
}

export function claimsFor(
  config: AnchorConfig,
  who: { account: string; memo: string | null; challengeHash: string },
  nowSeconds: number,
): AuthClaims {
  return {
    iss: `${config.publicUrl}/auth`,
    sub: who.memo ? `${who.account}:${who.memo}` : who.account,
    iat: nowSeconds,
    exp: nowSeconds + config.jwtTtlSeconds,
    jti: who.challengeHash,
  };
}

export function issueToken(config: AnchorConfig, claims: AuthClaims): Promise<string> {
  return sign({ ...claims }, config.jwtSecret, 'HS256');
}

const b64url = (buf: Buffer) => buf.toString('base64url');

/**
 * Returns the claims, or null when the token is malformed, tampered with or
 * expired at `nowSeconds`. Expiry follows the anchor's clock, not the
 * machine's, so a test that moves the clock moves token expiry with it.
 */
export async function readToken(
  config: AnchorConfig,
  token: string,
  nowSeconds: number,
): Promise<AuthClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts as [string, string, string];
  try {
    const head = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as { alg?: string };
    if (head.alg !== 'HS256') return null;
    const expected = Buffer.from(
      b64url(createHmac('sha256', config.jwtSecret).update(`${header}.${payload}`).digest()),
    );
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Partial<AuthClaims>;
    if (typeof claims.sub !== 'string' || claims.iss !== `${config.publicUrl}/auth`) return null;
    if (typeof claims.exp !== 'number' || nowSeconds >= claims.exp) return null;
    if (typeof claims.iat === 'number' && claims.iat > nowSeconds + 60) return null;
    return claims as AuthClaims;
  } catch {
    return null;
  }
}
