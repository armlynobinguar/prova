import type { Keypair } from '@stellar/stellar-sdk';
import { Horizon, HorizonError, type HorizonOptions } from './horizon.ts';
import { stampTransaction } from './transaction.ts';

/** Where a report's digest was put on testnet, so anyone can look it up. */
export interface ReportStamp {
  scheme: 'prova-stamp-v1';
  network: 'testnet';
  /** The digest stamped: the signature's, so the stamp vouches for exactly what was signed. */
  digest: string;
  txHash: string;
  ledger: number;
  /** The account that sent it. */
  account: string;
  stampedAt: string;
  /** The transaction on a public explorer. */
  explorer: string;
}

export const explorerUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

/**
 * Puts `digest` on testnet as the hash memo of a transaction from `key`'s
 * account, funding the account with Friendbot the first time. Retries once
 * when another stamp from the same account took its sequence first.
 */
export async function stampDigest(
  digest: string,
  key: Keypair,
  o: HorizonOptions & { now?: () => Date } = {},
): Promise<ReportStamp> {
  const horizon = new Horizon(o);
  const account = key.publicKey();
  let sequence = await horizon.sequence(account);
  if (sequence === null) {
    await horizon.fund(account);
    sequence = await horizon.sequence(account);
    if (sequence === null)
      throw new HorizonError('Friendbot funded the account, but Horizon doesn’t have it yet');
  }
  let sent: { hash: string; ledger: number };
  try {
    sent = await horizon.submit(stampTransaction(key, sequence, digest));
  } catch (e) {
    if (!(e instanceof HorizonError) || !/tx_bad_seq/.test(e.message)) throw e;
    sent = await horizon.submit(stampTransaction(key, (await horizon.sequence(account))!, digest));
  }
  return {
    scheme: 'prova-stamp-v1',
    network: 'testnet',
    digest,
    txHash: sent.hash,
    ledger: sent.ledger,
    account,
    stampedAt: (o.now?.() ?? new Date()).toISOString(),
    explorer: explorerUrl(sent.hash),
  };
}
