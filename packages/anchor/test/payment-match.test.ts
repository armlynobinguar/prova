import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import type { IncomingPayment } from '../src/payments/incoming.ts';
import { MemoryPaymentLog } from '../src/payments/incoming.ts';
import { matchPayment } from '../src/payments/match.ts';
import { MemoryTransactionStore } from '../src/sep31/store.ts';
import { makeTransaction } from './sep31-fixtures.ts';

const receiving = Keypair.random().publicKey();

function setup() {
  const store = new MemoryTransactionStore();
  const tx = makeTransaction({ stellarAccountId: receiving, stellarMemo: '42' });
  store.save(tx);
  const pay = (o: Partial<IncomingPayment> = {}): IncomingPayment => ({
    id: 'op-1',
    transactionHash: 'abc',
    from: Keypair.random().publicKey(),
    to: receiving,
    asset: tx.amountInAsset,
    amount: '100.0000000',
    memoType: 'id',
    memo: '42',
    at: 5_000,
    source: 'simulated',
    ...o,
  });
  return { store, tx, pay };
}

describe('matchPayment', () => {
  it('matches by memo, asset and amount, whatever the trailing zeros', () => {
    const { store, tx, pay } = setup();
    expect(matchPayment(store, receiving, pay())).toEqual({ kind: 'matched', tx });
  });

  it('ignores payments to another account, without a memo, or with another memo type', () => {
    const { store, pay } = setup();
    expect(matchPayment(store, receiving, pay({ to: Keypair.random().publicKey() })).kind).toBe('unmatched');
    expect(matchPayment(store, receiving, pay({ memoType: 'none', memo: null }))).toMatchObject({
      reason: /no memo/,
    });
    expect(matchPayment(store, receiving, pay({ memoType: 'text', memo: '42' }))).toMatchObject({
      reason: /text memo/,
    });
    expect(matchPayment(store, receiving, pay({ memo: '43' }))).toMatchObject({
      reason: /No transaction has memo 43/,
    });
  });

  it('flags the wrong asset or the wrong amount', () => {
    const { store, pay } = setup();
    expect(matchPayment(store, receiving, pay({ asset: 'stellar:native' }))).toMatchObject({
      kind: 'mismatched',
      problem: 'asset',
    });
    expect(matchPayment(store, receiving, pay({ amount: '99.9999999' }))).toMatchObject({
      kind: 'mismatched',
      problem: 'amount',
      reason: 'Paid 99.9999999, but the transaction expects 100',
    });
  });

  it('calls a second payment for a paid transaction late', () => {
    const { store, tx, pay } = setup();
    tx.status = 'pending_receiver';
    expect(matchPayment(store, receiving, pay())).toMatchObject({ kind: 'late', reason: /pending_receiver/ });
  });
});

describe('MemoryPaymentLog', () => {
  it('remembers which payments it has handled', () => {
    const { pay } = setup();
    const log = new MemoryPaymentLog();
    log.add({ payment: pay(), outcome: 'matched', transactionId: 'tx-1', reason: 'ok' });
    expect(log.has('op-1')).toBe(true);
    expect(log.has('op-2')).toBe(false);
    expect(log.list()).toHaveLength(1);
    log.clear();
    expect(log.has('op-1')).toBe(false);
  });
});
