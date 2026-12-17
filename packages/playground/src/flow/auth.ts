import { Keypair, TransactionBuilder, type Transaction } from '@stellar/stellar-base';
import type { RecordingClient } from './exchange.ts';
import { anchorError, done, failed, type StepResult } from './result.ts';
import type { Session } from './session.ts';
import { pathOf } from './toml.ts';

/**
 * Checks a SEP-10 challenge the way a wallet must before signing it: it is a
 * transaction from the anchor's signing key, with sequence 0 (so it can never
 * be submitted), and the anchor has already signed it. Returns a reason, or null.
 */
export function challengeProblem(tx: Transaction, signingKey: string): string | null {
  if (tx.source !== signingKey) return `The challenge comes from ${tx.source}, not the anchor's SIGNING_KEY`;
  if (tx.sequence !== '0')
    return 'The challenge has a sequence number, so it could be submitted: never sign it';
  const anchor = Keypair.fromPublicKey(signingKey);
  const hash = tx.hash();
  const signed = tx.signatures.some(
    (s) => s.hint().equals(anchor.signatureHint()) && anchor.verify(hash, s.signature()),
  );
  if (!signed) return 'The anchor did not sign the challenge';
  return null;
}

/**
 * Signs the answer to GET /auth with `keypair`, if a wallet may: right network,
 * right signer, never submittable. Otherwise says why not.
 */
export function signChallenge(
  answer: unknown,
  anchor: { signingKey: string; networkPassphrase: string },
  keypair: Keypair,
): { ok: true; xdr: string } | { ok: false; error: string; hint?: string } {
  const { transaction, network_passphrase } = (answer ?? {}) as Record<string, unknown>;
  if (typeof transaction !== 'string') return { ok: false, error: 'The answer has no transaction' };
  const passphrase = typeof network_passphrase === 'string' ? network_passphrase : anchor.networkPassphrase;
  if (passphrase !== anchor.networkPassphrase)
    return { ok: false, error: 'The challenge is for another network than stellar.toml says' };
  let tx: Transaction;
  try {
    tx = TransactionBuilder.fromXDR(transaction, passphrase) as Transaction;
  } catch {
    return { ok: false, error: 'The challenge is not a valid Stellar transaction' };
  }
  const problem = challengeProblem(tx, anchor.signingKey);
  if (problem)
    return { ok: false, error: problem, hint: 'A wallet must refuse to sign a challenge like this.' };
  tx.sign(keypair);
  return { ok: true, xdr: tx.toXDR() };
}

/** SEP-10: get a challenge, check it, sign it with the session's test key, and swap it for a token. */
export async function login(session: Session, client: RecordingClient): Promise<StepResult> {
  if (!session.anchor) return failed('Discover the anchor first');
  const path = pathOf(session.anchor.webAuthEndpoint);
  const account = session.keypair.publicKey();

  const challenge = await client.call<{ transaction?: string; network_passphrase?: string; error?: string }>(
    'auth',
    'GET',
    `${path}?account=${account}`,
  );
  if (!challenge.ok || !challenge.body.transaction)
    return failed(anchorError(challenge.status, challenge.body));
  const signed = signChallenge(challenge.body, session.anchor, session.keypair);
  if (!signed.ok) return failed(signed.error, signed.hint);
  const token = await client.call<{ token?: string }>('auth', 'POST', path, {
    body: { transaction: signed.xdr },
  });
  if (!token.ok || !token.body.token) return failed(anchorError(token.status, token.body));
  session.token = token.body.token;
  return done(`Logged in as ${account.slice(0, 6)}…${account.slice(-4)}`);
}
