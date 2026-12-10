import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { fetchPayments, fromHorizon, type HorizonPaymentRecord } from '../src/payments/horizon.ts';
import type { IncomingPayment } from '../src/payments/incoming.ts';
import { PaymentWatcher } from '../src/payments/watcher.ts';

const account = Keypair.random().publicKey();
const issuer = Keypair.random().publicKey();

function record(o: Partial<HorizonPaymentRecord> = {}): HorizonPaymentRecord {
  return {
    id: '100',
    paging_token: '100',
    type: 'payment',
    transaction_successful: true,
    transaction_hash: 'deadbeef',
    created_at: '2026-12-10T01:02:03Z',
    from: Keypair.random().publicKey(),
    to: account,
    asset_type: 'credit_alphanum4',
    asset_code: 'USDC',
    asset_issuer: issuer,
    amount: '100.0000000',
    transaction: { memo_type: 'id', memo: '42' },
    ...o,
  };
}

describe('fromHorizon', () => {
  it('reads a payment with its memo', () => {
    expect(fromHorizon(record(), account)).toMatchObject({
      id: '100',
      to: account,
      asset: `stellar:USDC:${issuer}`,
      amount: '100.0000000',
      memoType: 'id',
      memo: '42',
      at: Date.parse('2026-12-10T01:02:03Z'),
      source: 'horizon',
    });
  });

  it('reads native and path payments by what arrived', () => {
    expect(fromHorizon(record({ asset_type: 'native' }), account)?.asset).toBe('stellar:native');
    expect(fromHorizon(record({ type: 'path_payment_strict_send' }), account)).not.toBeNull();
  });

  it('skips failed payments, other operations and payments out of the account', () => {
    expect(fromHorizon(record({ transaction_successful: false }), account)).toBeNull();
    expect(fromHorizon(record({ type: 'create_account' }), account)).toBeNull();
    expect(fromHorizon(record({ to: Keypair.random().publicKey() }), account)).toBeNull();
  });

  it('treats a payment without a memo as memo none', () => {
    expect(fromHorizon(record({ transaction: { memo_type: 'none' } }), account)).toMatchObject({
      memoType: 'none',
      memo: null,
    });
  });
});

function horizon(pages: HorizonPaymentRecord[][]) {
  const urls: string[] = [];
  const fetch = async (url: string) => {
    urls.push(url);
    const records = pages.shift() ?? [];
    return new Response(JSON.stringify({ _embedded: { records } }), { status: 200 });
  };
  return { fetch, urls };
}

describe('fetchPayments', () => {
  it('asks for the next page in ledger order with transactions joined', async () => {
    const { fetch, urls } = horizon([[record()]]);
    const page = await fetchPayments('https://horizon.test', account, 'now', fetch);
    expect(urls[0]).toBe(
      `https://horizon.test/accounts/${account}/payments?cursor=now&order=asc&limit=200&join=transactions`,
    );
    expect(page.cursor).toBe('100');
    expect(page.payments).toHaveLength(1);
  });

  it('reads an account Horizon has not seen yet as empty', async () => {
    const page = await fetchPayments(
      'https://h',
      account,
      'now',
      async () => new Response('', { status: 404 }),
    );
    expect(page).toEqual({ payments: [], cursor: 'now' });
  });

  it('throws on other Horizon errors', async () => {
    await expect(
      fetchPayments('https://h', account, 'now', async () => new Response('', { status: 503 })),
    ).rejects.toThrow(/503/);
  });
});

describe('PaymentWatcher', () => {
  it('reads every ready page, past pages with nothing for us, and keeps its place', async () => {
    const { fetch, urls } = horizon([
      [
        record({ id: '1', paging_token: '1' }),
        record({ id: '2', paging_token: '2', type: 'create_account' }),
      ],
      [record({ id: '3', paging_token: '3', type: 'create_account' })],
      [record({ id: '4', paging_token: '4' })],
      [],
    ]);
    const got: IncomingPayment[] = [];
    const watcher = new PaymentWatcher({
      horizonUrl: 'https://h',
      account,
      fetch,
      onPayment: (p) => got.push(p),
    });
    expect(await watcher.poll()).toBe(2);
    expect(got.map((p) => p.id)).toEqual(['1', '4']);
    expect(watcher.position).toBe('4');
    expect(urls.at(-1)).toContain('cursor=4');
  });
});
