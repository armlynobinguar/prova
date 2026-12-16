/** The parts of a SEP-10 token the checks need. The signature never leaves the page. */
export interface Claims {
  sub?: string;
  iat?: number;
  exp?: number;
  jti?: string;
}

function decode(part: string): unknown {
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** Reads a JWT's claims without verifying it: only the anchor can do that. Null when it isn't a JWT. */
export function claimsOf(token: string): Claims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const raw = decode(parts[1]!);
    if (typeof raw !== 'object' || raw === null) return null;
    const { sub, iat, exp, jti } = raw as Record<string, unknown>;
    return {
      ...(typeof sub === 'string' ? { sub } : {}),
      ...(typeof iat === 'number' ? { iat } : {}),
      ...(typeof exp === 'number' ? { exp } : {}),
      ...(typeof jti === 'string' ? { jti } : {}),
    };
  } catch {
    return null;
  }
}

/** The bearer token in an Authorization header, or null. */
export function bearerOf(header: string | null | undefined): string | null {
  return /^Bearer\s+(\S+)$/i.exec(header?.trim() ?? '')?.[1] ?? null;
}

const JWT = /\b(eyJ[\w-]+\.[\w-]+)\.[\w-]+/g;
const SEED = /\bS[A-Z2-7]{55}\b/g;

/**
 * Takes the secrets out of a body before it is kept: the signature of any JWT
 * (so a copied log can't be used to log in) and any Stellar secret seed.
 */
export function redact(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(JWT, '$1.[removed]').replace(SEED, 'S[secret removed]');
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)]));
  }
  return value;
}
