import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { digestOf } from './canonical.ts';

/** The one scheme there is. A new one gets a new name, so an old verifier refuses what it can't check. */
export const SCHEME = 'prova-ed25519-v1';

/** What a signed report carries, next to everything it covers. */
export interface ReportSignature {
  scheme: typeof SCHEME;
  /** The Stellar account (G...) whose key signed it. */
  signer: string;
  /** SHA-256 of the canonical report, without its signature, as hex. */
  digest: string;
  signedAt: string;
  /** Ed25519 over `prova-report:v1:<digest>`, base64. */
  value: string;
}

/** Fields a signature never covers: itself, and what is added after signing. */
export const UNSIGNED_FIELDS = ['signature', 'stamp'] as const;

/** What a signature covers: the object without the fields added after signing. */
export function bodyOf(signed: object): Record<string, unknown> {
  const body: Record<string, unknown> = { ...(signed as Record<string, unknown>) };
  for (const field of UNSIGNED_FIELDS) delete body[field];
  return body;
}

const message = (digest: string) => Buffer.from(`prova-report:v1:${digest}`, 'utf8');

/** Signs everything in `body` but its unsigned fields. */
export function signBody(body: object, key: Keypair, now: Date = new Date()): ReportSignature {
  const digest = digestOf(bodyOf(body));
  return {
    scheme: SCHEME,
    signer: key.publicKey(),
    digest,
    signedAt: now.toISOString(),
    value: key.sign(message(digest)).toString('base64'),
  };
}

/** The object with its signature in it. */
export function withSignature<T extends object>(
  body: T,
  key: Keypair,
  now?: Date,
): T & { signature: ReportSignature } {
  return { ...body, signature: signBody(body, key, now) };
}

export type Verification =
  | { ok: true; signer: string; digest: string; signedAt: string }
  | {
      ok: false;
      /** `unsigned`: no signature. `malformed`: not one Prova can read. `changed`: the report differs
       * from what was signed. `forged`: the signature isn't the signer's. `other-signer`: a valid
       * signature by someone you didn't expect. */
      problem: 'unsigned' | 'malformed' | 'changed' | 'forged' | 'other-signer';
      message: string;
      signer?: string;
    };

function readSignature(value: unknown): ReportSignature | null {
  const s = value as Partial<ReportSignature> | null;
  if (typeof s !== 'object' || s === null) return null;
  if (s.scheme !== SCHEME) return null;
  if (typeof s.signer !== 'string' || !StrKey.isValidEd25519PublicKey(s.signer)) return null;
  if (typeof s.digest !== 'string' || !/^[0-9a-f]{64}$/.test(s.digest)) return null;
  if (typeof s.signedAt !== 'string' || typeof s.value !== 'string') return null;
  return s as ReportSignature;
}

/**
 * Checks that `signed` is exactly what its signer signed. With `signer`, it
 * must also be that account's signature: anyone can sign a report they made
 * up with a key of their own.
 */
export function verifySigned(signed: unknown, o: { signer?: string } = {}): Verification {
  if (typeof signed !== 'object' || signed === null || Array.isArray(signed))
    return { ok: false, problem: 'malformed', message: 'Not a report: expected a JSON object' };
  const raw = (signed as Record<string, unknown>).signature;
  if (raw === undefined) return { ok: false, problem: 'unsigned', message: 'The report isn’t signed' };
  const s = readSignature(raw);
  if (!s)
    return { ok: false, problem: 'malformed', message: `The signature isn’t one Prova can read (${SCHEME})` };
  const digest = digestOf(bodyOf(signed));
  if (digest !== s.digest)
    return {
      ok: false,
      problem: 'changed',
      signer: s.signer,
      message: 'The report was changed after it was signed',
    };
  let valid = false;
  try {
    valid = Keypair.fromPublicKey(s.signer).verify(message(digest), Buffer.from(s.value, 'base64'));
  } catch {
    valid = false;
  }
  if (!valid)
    return { ok: false, problem: 'forged', signer: s.signer, message: `The signature isn’t ${s.signer}’s` };
  if (o.signer !== undefined && o.signer !== s.signer)
    return {
      ok: false,
      problem: 'other-signer',
      signer: s.signer,
      message: `Signed by ${s.signer}, not ${o.signer}`,
    };
  return { ok: true, signer: s.signer, digest, signedAt: s.signedAt };
}
