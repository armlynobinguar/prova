import type { Keypair } from '@stellar/stellar-sdk';
import { Account, BASE_FEE, Memo, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';

/**
 * The transaction that stamps a digest on testnet: the account bumps its
 * sequence to 0, which changes nothing, with the digest as its 32-byte hash
 * memo. It costs the base fee and moves no funds.
 */
export function stampTransaction(key: Keypair, sequence: string, digest: string): string {
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error('A stamp needs a SHA-256 digest: 64 hex characters');
  const tx = new TransactionBuilder(new Account(key.publicKey(), sequence), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.bumpSequence({ bumpTo: '0' }))
    .addMemo(Memo.hash(digest))
    .setTimeout(120)
    .build();
  tx.sign(key);
  return tx.toXDR();
}

/** A hash memo as Horizon gives it (base64) back to hex, to compare with a digest. */
export const memoHex = (base64: string) => Buffer.from(base64, 'base64').toString('hex');
