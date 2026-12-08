import { sign, verify } from 'hono/jwt';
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

/** Returns the claims, or null when the token is missing, tampered with or expired. */
export async function readToken(config: AnchorConfig, token: string): Promise<AuthClaims | null> {
  try {
    const payload = await verify(token, config.jwtSecret, 'HS256');
    if (typeof payload.sub !== 'string' || payload.iss !== `${config.publicUrl}/auth`) return null;
    return payload as unknown as AuthClaims;
  } catch {
    return null;
  }
}
