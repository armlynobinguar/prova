import { Keypair, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import type { RunContext } from '../types.ts';

/** What a wallet needs from stellar.toml to talk to a SEP-31 anchor. */
export interface AnchorInfo {
  networkPassphrase: string;
  signingKey: string;
  webAuth: string;
  kyc: string;
  quotes: string;
  payments: string;
}

/** Thrown when the app stops on purpose, e.g. a challenge it must not sign. */
export class Stop extends Error {}

/** Reads the four SEP endpoints and the signing key from stellar.toml. */
export async function discover(ctx: RunContext): Promise<AnchorInfo> {
  const res = await ctx.fetch(`${ctx.baseUrl}/.well-known/stellar.toml`);
  if (!res.ok) throw new Error(`stellar.toml answered ${res.status}`);
  const toml = await res.text();
  const read = (key: string) => {
    const m = new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, 'm').exec(toml);
    if (!m?.[1]) throw new Error(`stellar.toml has no ${key}`);
    return m[1];
  };
  return {
    networkPassphrase: read('NETWORK_PASSPHRASE'),
    signingKey: read('SIGNING_KEY'),
    webAuth: read('WEB_AUTH_ENDPOINT'),
    kyc: read('KYC_SERVER'),
    quotes: read('ANCHOR_QUOTE_SERVER'),
    payments: read('DIRECT_PAYMENT_SERVER'),
  };
}

/**
 * What a wallet must check before signing a SEP-10 challenge: it comes from
 * the anchor's SIGNING_KEY, has sequence 0 so it can never be submitted, is for
 * the network the toml names, and the anchor has signed it. Returns a reason.
 */
export function challengeProblem(tx: Transaction, info: AnchorInfo): string | null {
  if (tx.source !== info.signingKey) return 'the challenge does not come from the toml’s SIGNING_KEY';
  if (tx.sequence !== '0') return 'the challenge has a sequence number, so it could be submitted';
  const anchor = Keypair.fromPublicKey(info.signingKey);
  const hash = tx.hash();
  const signed = tx.signatures.some(
    (s) => s.hint().equals(anchor.signatureHint()) && anchor.verify(hash, s.signature()),
  );
  if (!signed) return 'the anchor’s signature does not verify for this network';
  return null;
}

/** SEP-10: checks the challenge, signs it and swaps it for a JWT. Stops rather than sign a bad one. */
export async function login(ctx: RunContext, info: AnchorInfo): Promise<string> {
  const account = ctx.keypair.publicKey();
  const res = await ctx.fetch(`${info.webAuth}?account=${account}`);
  const body = (await res.json()) as { transaction?: string; network_passphrase?: string; error?: string };
  if (!res.ok || !body.transaction) throw new Error(`No challenge: ${body.error ?? res.status}`);
  if (body.network_passphrase && body.network_passphrase !== info.networkPassphrase) {
    ctx.note('told-user', 'The anchor’s challenge is for another network. Not signing it.');
    throw new Stop('challenge for another network');
  }
  const tx = TransactionBuilder.fromXDR(body.transaction, info.networkPassphrase) as Transaction;
  const problem = challengeProblem(tx, info);
  if (problem) {
    ctx.note('told-user', `Not signing the anchor’s challenge: ${problem}.`);
    throw new Stop(problem);
  }
  tx.sign(ctx.keypair);
  const tokenRes = await ctx.fetch(info.webAuth, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ transaction: tx.toXDR() }),
  });
  const token = (await tokenRes.json()) as { token?: string; error?: string };
  if (!tokenRes.ok || !token.token) throw new Error(`Login failed: ${token.error ?? tokenRes.status}`);
  return token.token;
}

export interface Session {
  info: AnchorInfo;
  token: string;
  /** Logs in again when the anchor says the token has expired. */
  reauthenticate: boolean;
}

/**
 * An authenticated JSON request. On a 401 it logs in again once and retries,
 * if the session allows it; otherwise it gives up, as a careless app would.
 */
export async function authed(
  ctx: RunContext,
  s: Session,
  method: string,
  url: string,
  body?: unknown,
): Promise<Response> {
  const send = () =>
    ctx.fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${s.token}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  const res = await send();
  if (res.status !== 401) return res;
  if (!s.reauthenticate) {
    ctx.note('gave-up', 'The session expired. Please log in again.');
    throw new Stop('session expired');
  }
  s.token = await login(ctx, s.info);
  return send();
}
