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
  ttlSeconds = config.jwtTtlSeconds,
): AuthClaims {
  return {
    iss: `${config.publicUrl}/auth`,
    sub: who.memo ? `${who.account}:${who.memo}` : who.account,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
    jti: who.challengeHash,
  };
}

export function issueToken(config: AnchorConfig, claims: AuthClaims): Promise<string> {
  return sign({ ...claims }, config.jwtSecret, 'HS256');
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** base64url to bytes, with the standard decoder both Node and browsers have. */
function fromB64url(value: string): Uint8Array<ArrayBuffer> {
  const b64 = value
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(value.length / 4) * 4, '=');
  const text = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(text.length));
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

const jsonOf = (value: string): unknown => JSON.parse(decoder.decode(fromB64url(value)));

/** The HMAC key for the JWT secret, as Web Crypto wants it. */
function hmacKey(secret: string) {
  return globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
}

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
    const head = jsonOf(header) as { alg?: string };
    if (head.alg !== 'HS256') return null;
    // Web Crypto's verify compares in constant time, as a MAC check must.
    const valid = await globalThis.crypto.subtle.verify(
      'HMAC',
      await hmacKey(config.jwtSecret),
      fromB64url(signature),
      encoder.encode(`${header}.${payload}`),
    );
    if (!valid) return null;
    const claims = jsonOf(payload) as Partial<AuthClaims>;
    if (typeof claims.sub !== 'string' || claims.iss !== `${config.publicUrl}/auth`) return null;
    if (typeof claims.exp !== 'number' || nowSeconds >= claims.exp) return null;
    if (typeof claims.iat === 'number' && claims.iat > nowSeconds + 60) return null;
    return claims as AuthClaims;
  } catch {
    return null;
  }
}
