import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { checkStamp } from '../src/stamp/check.ts';
import { stampDigest } from '../src/stamp/stamp.ts';
import { fakeHorizon } from './stamp-fake.ts';

const digest = '9f'.repeat(32);

describe('checkStamp', () => {
  it('takes the ledger, time and account from testnet, not from the file', async () => {
    const horizon = fakeHorizon();
    const key = Keypair.random();
    const stamp = await stampDigest(digest, key, horizon.options);
    const check = await checkStamp({ ...stamp, ledger: 1, account: 'GFAKE' }, digest, horizon.options);
    expect(check).toEqual({
      ok: true,
      ledger: 1001,
      closedAt: expect.stringMatching(/^2026-12-18T07:00/),
      txHash: stamp.txHash,
      account: key.publicKey(),
    });
  });

  it('refuses a stamp for another digest, a missing or failed transaction', async () => {
    const horizon = fakeHorizon();
    const stamp = await stampDigest(digest, Keypair.random(), horizon.options);
    expect(await checkStamp(stamp, 'aa'.repeat(32), horizon.options)).toMatchObject({
      problem: 'other-digest',
    });
    // A stamp claiming this digest, pointing at a transaction that stamps another.
    const other = await stampDigest('bb'.repeat(32), Keypair.random(), horizon.options);
    expect(await checkStamp({ ...other, digest }, digest, horizon.options)).toMatchObject({
      problem: 'other-digest',
      message: `Transaction ${other.txHash} stamps something else`,
    });
    expect(await checkStamp({ ...stamp, txHash: 'cd'.repeat(32) }, digest, horizon.options)).toMatchObject({
      problem: 'missing',
    });
    horizon.txs.get(stamp.txHash)!.successful = false;
    expect(await checkStamp(stamp, digest, horizon.options)).toMatchObject({ problem: 'failed' });
  });

  it('says when it can’t read the stamp or reach Horizon', async () => {
    expect(await checkStamp({ scheme: 'x' }, digest)).toMatchObject({ problem: 'malformed' });
    const down = async () => {
      throw new TypeError('fetch failed');
    };
    const stamp = { scheme: 'prova-stamp-v1', network: 'testnet', digest, txHash: 'ab'.repeat(32) };
    expect(await checkStamp(stamp, digest, { fetch: down })).toMatchObject({ problem: 'unreachable' });
  });
});
