import { Keypair } from '@stellar/stellar-sdk';

/**
 * Signs a callback the way SEP-31 (and SEP-12) describe: the anchor's
 * SIGNING_KEY signs `<timestamp>.<host>.<body>`, and the receiver checks it
 * against the key in the anchor's stellar.toml. The header value is
 * `t=<timestamp>, s=<base64 signature>`.
 */
export function signCallback(secret: string, url: string, body: string, timestampSeconds: number): string {
  const host = new URL(url).host;
  const payload = Buffer.from(`${timestampSeconds}.${host}.${body}`);
  const signature = Keypair.fromSecret(secret).sign(payload).toString('base64');
  return `t=${timestampSeconds}, s=${signature}`;
}

export type SignatureCheck = { ok: true; timestamp: number } | { ok: false; error: string };

/**
 * What a callback receiver should do with the header: parse it, check the
 * signature over its own host, and refuse anything older than `maxAgeSeconds`.
 * Prova uses it in tests, and the guide points integrators at it.
 */
export function verifyCallback(
  header: string,
  signingKey: string,
  url: string,
  body: string,
  nowSeconds: number,
  maxAgeSeconds = 120,
): SignatureCheck {
  const parts = Object.fromEntries(
    header.split(',').map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }),
  );
  const t = Number(parts.t);
  if (!Number.isInteger(t) || !parts.s)
    return { ok: false, error: 'The header must look like t=<timestamp>, s=<signature>' };
  if (Math.abs(nowSeconds - t) > maxAgeSeconds)
    return { ok: false, error: `The callback is ${Math.abs(nowSeconds - t)} seconds old` };
  const payload = Buffer.from(`${t}.${new URL(url).host}.${body}`);
  let valid = false;
  try {
    valid = Keypair.fromPublicKey(signingKey).verify(payload, Buffer.from(parts.s, 'base64'));
  } catch {
    valid = false;
  }
  return valid
    ? { ok: true, timestamp: t }
    : { ok: false, error: 'The signature does not match the anchor signing key' };
}
