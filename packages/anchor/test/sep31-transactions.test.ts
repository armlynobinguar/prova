import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { defaultKycRules } from '../src/sep12/rules.ts';
import type { TransactionView } from '../src/sep31/transaction.ts';
import { call, errorOf, login } from './helpers.ts';
import { config, RECEIVER, SENDER, sep31Setup, USDC } from './sep31-helpers.ts';

interface Created {
  id: string;
  stellar_account_id: string;
  stellar_memo_type: string;
  stellar_memo: string;
}

describe('SEP-31 POST /transactions', () => {
  it('opens a transaction and says where to pay, with an ID memo', async () => {
    const { app, token, senderId, receiverId } = await sep31Setup();
    const res = await call(app, 'POST', '/sep31/transactions', token, {
      amount: '100',
      asset_code: 'USDC',
      sender_id: senderId,
      receiver_id: receiverId,
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as Created;
    expect(body.stellar_account_id).toBe(config.receivingAccount);
    expect(body.stellar_memo_type).toBe('id');
    expect(body.stellar_memo).toMatch(/^\d+$/);
  });

  it('shows the new transaction as pending_sender, with the fee taken from the amount', async () => {
    const { app, token, senderId, receiverId } = await sep31Setup();
    const created = (await (
      await call(app, 'POST', '/sep31/transactions', token, {
        amount: '100',
        asset_code: 'USDC',
        sender_id: senderId,
        receiver_id: receiverId,
      })
    ).json()) as Created;
    const res = await call(app, 'GET', `/sep31/transactions/${created.id}`, token);
    expect(res.status).toBe(200);
    const { transaction } = (await res.json()) as { transaction: TransactionView };
    expect(transaction).toMatchObject({
      id: created.id,
      status: 'pending_sender',
      amount_in: '100',
      amount_in_asset: USDC,
      amount_out: '99.5',
      amount_out_asset: USDC,
      fee_details: { total: '0.5', asset: USDC },
      stellar_memo: created.stellar_memo,
      started_at: '2026-12-10T00:00:00.000Z',
    });
  });

  it('needs a SEP-10 token', async () => {
    const { app } = await sep31Setup();
    expect((await call(app, 'POST', '/sep31/transactions', null, {})).status).toBe(401);
  });

  it('refuses another asset, a bad amount and amounts outside the limits', async () => {
    const { app, token, senderId, receiverId } = await sep31Setup();
    const post = (o: Record<string, string>) =>
      call(app, 'POST', '/sep31/transactions', token, {
        amount: '100',
        asset_code: 'USDC',
        sender_id: senderId,
        receiver_id: receiverId,
        ...o,
      });
    expect(await errorOf(await post({ asset_code: 'EURC' }))).toMatch(/EURC is not received here/);
    expect(await errorOf(await post({ asset_issuer: Keypair.random().publicKey() }))).toMatch(
      /not the issuer/,
    );
    expect(await errorOf(await post({ amount: '1.12345678' }))).toMatch(/at most 7 decimals/);
    expect(await errorOf(await post({ amount: '0.5' }))).toBe('amount is below the minimum of 1 USDC');
    expect(await errorOf(await post({ amount: '10000.01' }))).toBe(
      'amount is above the maximum of 10000 USDC',
    );
  });

  it('answers customer_info_needed with the type when a customer is missing or incomplete', async () => {
    const { app, token, senderId, customer } = await sep31Setup();
    const res = await call(app, 'POST', '/sep31/transactions', token, {
      amount: '100',
      asset_code: 'USDC',
      sender_id: senderId,
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'customer_info_needed', type: 'sep31-receiver' });

    const partial = await customer({
      type: 'sep31-receiver',
      first_name: 'Cy',
      last_name: 'Go',
      memo: '7',
      memo_type: 'id',
    });
    const res2 = await call(app, 'POST', '/sep31/transactions', token, {
      amount: '100',
      asset_code: 'USDC',
      sender_id: senderId,
      receiver_id: partial,
    });
    expect(await res2.json()).toEqual({ error: 'customer_info_needed', type: 'sep31-receiver' });
  });

  it('refuses customers swapped round, still processing, rejected, or registered by someone else', async () => {
    const kyc = defaultKycRules();
    const { app, token, senderId, receiverId } = await sep31Setup({ kyc });
    const post = (s: string, r: string) =>
      call(app, 'POST', '/sep31/transactions', token, {
        amount: '100',
        asset_code: 'USDC',
        sender_id: s,
        receiver_id: r,
      });
    expect(await errorOf(await post(receiverId, senderId))).toMatch(
      /is a sep31-receiver customer, not sep31-sender/,
    );

    kyc.outcomeByType['sep31-receiver'] = { status: 'REJECTED', message: 'Sanctions hit' };
    expect(await errorOf(await post(senderId, receiverId))).toMatch(/REJECTED by SEP-12/);
    kyc.outcomeByType = {};

    // A sender another anchor registered on this same Prova.
    const stranger = await login(app, Keypair.random());
    const theirs = (await (await call(app, 'PUT', '/sep12/customer', stranger, SENDER)).json()) as {
      id: string;
    };
    const res = await post(theirs.id, receiverId);
    expect(await res.json()).toEqual({ error: 'customer_info_needed', type: 'sep31-sender' });
  });

  it('refuses a receiver still in PROCESSING', async () => {
    const { app, token, senderId, customer } = await sep31Setup({
      kyc: defaultKycRules({ processingSeconds: 60 }),
    });
    const slow = await customer({ ...RECEIVER, memo: '9', memo_type: 'id' });
    const res = await call(app, 'POST', '/sep31/transactions', token, {
      amount: '100',
      asset_code: 'USDC',
      sender_id: senderId,
      receiver_id: slow,
    });
    expect(await errorOf(res)).toMatch(/still being reviewed/);
  });

  it('refuses half a refund memo, and unknown refund memo types', async () => {
    const { app, token, senderId, receiverId } = await sep31Setup();
    const post = (o: Record<string, string>) =>
      call(app, 'POST', '/sep31/transactions', token, {
        amount: '100',
        asset_code: 'USDC',
        sender_id: senderId,
        receiver_id: receiverId,
        ...o,
      });
    expect(await errorOf(await post({ refund_memo: '5' }))).toMatch(/together/);
    expect(await errorOf(await post({ refund_memo: '5', refund_memo_type: 'emoji' }))).toMatch(
      /refund_memo_type/,
    );
    expect((await post({ refund_memo: '5', refund_memo_type: 'id' })).status).toBe(201);
  });

  it('needs a quote to pay out another asset, or when the rules demand one', async () => {
    const { app, token, senderId, receiverId, sep31 } = await sep31Setup();
    const post = (o: Record<string, string> = {}) =>
      call(app, 'POST', '/sep31/transactions', token, {
        amount: '100',
        asset_code: 'USDC',
        sender_id: senderId,
        receiver_id: receiverId,
        ...o,
      });
    expect(await errorOf(await post({ destination_asset: 'iso4217:PHP' }))).toMatch(/needs a quote/);
    sep31.quotesRequired = true;
    expect(await errorOf(await post())).toMatch(/quote_id is required/);
  });
});

describe('SEP-31 GET /transactions/:id', () => {
  it('only shows a transaction to the account that opened it', async () => {
    const { app, token, senderId, receiverId } = await sep31Setup();
    const { id } = (await (
      await call(app, 'POST', '/sep31/transactions', token, {
        amount: '100',
        asset_code: 'USDC',
        sender_id: senderId,
        receiver_id: receiverId,
      })
    ).json()) as Created;
    const stranger = await login(app, Keypair.random());
    expect((await call(app, 'GET', `/sep31/transactions/${id}`, stranger)).status).toBe(404);
    expect((await call(app, 'GET', '/sep31/transactions/nope', token)).status).toBe(404);
  });
});
