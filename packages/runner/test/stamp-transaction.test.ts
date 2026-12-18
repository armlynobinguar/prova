import { Keypair, Networks, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { memoHex, stampTransaction } from '../src/stamp/transaction.ts';

const digest = 'ab'.repeat(32);

describe('stampTransaction', () => {
  it('carries the digest as a hash memo, on testnet, and moves nothing', () => {
    const key = Keypair.random();
    const tx = TransactionBuilder.fromXDR(
      stampTransaction(key, '100', digest),
      Networks.TESTNET,
    ) as Transaction;
    expect(tx.source).toBe(key.publicKey());
    expect(tx.sequence).toBe('101');
    expect(tx.memo.type).toBe('hash');
    expect((tx.memo.value as Buffer).toString('hex')).toBe(digest);
    expect(tx.operations).toEqual([expect.objectContaining({ type: 'bumpSequence', bumpTo: '0' })]);
    expect(tx.fee).toBe('100');
    expect(key.verify(tx.hash(), tx.signatures[0]!.signature())).toBe(true);
  });

  it('refuses anything but a digest', () => {
    expect(() => stampTransaction(Keypair.random(), '1', 'nope')).toThrow(/64 hex/);
  });

  it('reads a memo back as hex', () => {
    expect(memoHex(Buffer.from(digest, 'hex').toString('base64'))).toBe(digest);
  });
});
