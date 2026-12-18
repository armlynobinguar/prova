import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { stampDigest } from '../src/stamp/stamp.ts';
import { memoHex } from '../src/stamp/transaction.ts';
import { fakeHorizon } from './stamp-fake.ts';

const digest = '9f'.repeat(32);

describe('stampDigest', () => {
  it('funds a new account, then puts the digest on testnet', async () => {
    const horizon = fakeHorizon();
    const key = Keypair.random();
    const stamp = await stampDigest(digest, key, { ...horizon.options, now: () => new Date(0) });
    expect(stamp).toMatchObject({
      scheme: 'prova-stamp-v1',
      network: 'testnet',
      digest,
      ledger: 1001,
      account: key.publicKey(),
      stampedAt: '1970-01-01T00:00:00.000Z',
      explorer: `https://stellar.expert/explorer/testnet/tx/${stamp.txHash}`,
    });
    expect(memoHex(horizon.txs.get(stamp.txHash)!.memo as string)).toBe(digest);
    // The second stamp uses the funded account as it is.
    const next = await stampDigest('aa'.repeat(32), key, horizon.options);
    expect(next.ledger).toBe(1002);
  });

  it('tries once more when another stamp took the sequence', async () => {
    const horizon = fakeHorizon();
    const key = Keypair.random();
    await stampDigest(digest, key, horizon.options);
    horizon.refuse('tx_bad_seq');
    expect((await stampDigest(digest, key, horizon.options)).ledger).toBe(1002);
    horizon.refuse('tx_insufficient_balance');
    await expect(stampDigest(digest, key, horizon.options)).rejects.toThrow(
      'Horizon refused the stamp: tx_insufficient_balance',
    );
  });
});
