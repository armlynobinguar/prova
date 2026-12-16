import {
  Account,
  Asset,
  BASE_FEE,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from '@stellar/stellar-base';
import { describe, expect, it } from 'vitest';
import { judge } from '../src/checks/index.ts';
import { ANCHOR, call, checksOf } from './world.ts';

const anchor = Keypair.random().publicKey();
const opened = call({
  sep: 'SEP-31',
  route: 'transactions',
  method: 'POST',
  url: `${ANCHOR}/sep31/transactions`,
  requestBody: { amount: '250', asset_code: 'USDC', sender_id: 's', receiver_id: 'r' },
  responseBody: { id: 't1', stellar_account_id: anchor, stellar_memo_type: 'id', stellar_memo: '77' },
});

/** The app submitting a real payment transaction to Horizon. */
function submit(o: { amount?: string; memo?: Memo; to?: string } = {}) {
  const key = Keypair.random();
  const tx = new TransactionBuilder(new Account(key.publicKey(), '1'), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
    memo: o.memo ?? Memo.id('77'),
  })
    .addOperation(
      Operation.payment({
        destination: o.to ?? anchor,
        asset: new Asset('USDC', anchor),
        amount: o.amount ?? '250',
      }),
    )
    .setTimeout(60)
    .build();
  tx.sign(key);
  return call({
    sep: 'SEP-31',
    route: 'payment',
    method: 'POST',
    url: 'https://horizon-testnet.stellar.org/transactions',
    requestBody: { tx: tx.toXDR() },
  });
}
const paid = (o = {}) => checksOf(judge([opened, submit(o)]), 'payment');

describe('a payment submitted to Horizon', () => {
  it('is read from its XDR and matches the transaction', () => {
    expect(Object.values(paid()).map((c) => c.ok)).toEqual([true, true, true]);
  });
  it('fails on amount, memo, memo type or destination', () => {
    expect(paid({ amount: '249' }).amount?.text).toBe('Paid 249.0000000, but amount_in is 250');
    expect(paid({ memo: Memo.id('78') }).memo?.ok).toBe(false);
    expect(paid({ memo: Memo.text('77') }).memo?.ok).toBe(false);
    expect(paid({ memo: Memo.none() }).memo?.text).toContain('No memo');
    expect(paid({ to: Keypair.random().publicKey() }).destination?.ok).toBe(false);
  });
  it('is none of Prova’s business before any SEP-31 transaction', () => {
    expect(judge([submit()])).toEqual([]);
  });
});
