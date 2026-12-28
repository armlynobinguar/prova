import { describe, expect, it } from 'vitest';
import { MemoryCallStore } from '../src/calls/store.ts';
import { createApp } from '../src/app.ts';
import { defaultKycRules } from '../src/sep12/rules.ts';
import { call, errorOf } from './helpers.ts';
import { config, PERSON, transferSetup } from './transfer-helpers.ts';

const deposit = (s: { client: { publicKey(): string } }, extra = '') =>
  `deposit?asset_code=USDC&account=${s.client.publicKey()}&funding_method=bank_account${extra}`;

describe('SEP-6 GET /info', () => {
  it('lists deposits and withdrawals, all behind SEP-10', async () => {
    const s = await transferSetup();
    const info = (await (await s.app.request('/sep6/info')).json()) as Record<
      string,
      Record<string, unknown>
    >;
    expect(info.deposit!.USDC).toEqual({
      enabled: true,
      authentication_required: true,
      min_amount: 1,
      max_amount: 10000,
      fee_fixed: 0.5,
      funding_methods: ['bank_account'],
    });
    expect(info.withdraw!.USDC).toMatchObject({ enabled: true, types: { bank_account: { fields: {} } } });
    expect(info.transaction).toEqual({ enabled: true, authentication_required: true });
    expect(info.transactions).toEqual({ enabled: true, authentication_required: true });
  });

  it('shows a disabled deposit and the narrowed limits', async () => {
    const s = await transferSetup({ transfers: { depositDisabled: ['USDC'], maxAmount: '50' } });
    const info = (await (await s.app.request('/sep6/info')).json()) as {
      deposit: { USDC: { enabled: boolean; max_amount: number } };
    };
    expect(info.deposit.USDC).toMatchObject({ enabled: false, max_amount: 50 });
  });
});

describe('SEP-6 GET /deposit', () => {
  it('opens a deposit with bank instructions', async () => {
    const s = await transferSetup();
    const res = await s.sep6(deposit(s, '&amount=100'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; instructions: Record<string, { value: string }> };
    expect(body).toMatchObject({
      id: expect.any(String),
      instructions: {
        'organization.bank_number': { value: '121122676', description: 'US bank routing number' },
        'organization.bank_account_number': { value: expect.any(String) },
      },
      eta: 1,
      min_amount: 1,
      max_amount: 10000,
      fee_fixed: 0.5,
    });
    expect(await s.transaction('sep6', body.id)).toMatchObject({
      kind: 'deposit',
      status: 'completed',
      amount_in: '100',
      amount_out: '99.5',
      instructions: body.instructions,
      to: s.client.publicKey(),
    });
  });

  it('waits for the fiat while fiatArrivalSeconds runs', async () => {
    const s = await transferSetup({ transfers: { fiatArrivalSeconds: 60 } });
    const { id } = (await (await s.sep6(deposit(s))).json()) as { id: string };
    expect((await s.transaction('sep6', id)).status).toBe('pending_user_transfer_start');
    s.advance(60);
    expect(await s.transaction('sep6', id)).toMatchObject({ status: 'completed', amount_in: '100' });
  });

  it('answers 403 authentication_required without a token', async () => {
    const s = await transferSetup();
    const res = await call(s.app, 'GET', '/sep6/deposit?asset_code=USDC', null);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ type: 'authentication_required' });
  });

  it.each([
    ['deposit?account=G', 'asset_code is required'],
    ['deposit?asset_code=USDC', 'account is required'],
    ['deposit?asset_code=USDC&account=nope', 'account must be a Stellar account'],
    ['deposit?asset_code=USDC&account=GA&amount=0.1', 'amount must be between 1 and 10000'],
    ['deposit?asset_code=EURC&account=GA', 'not supported'],
  ])('refuses %s with 400', async (path, error) => {
    const s = await transferSetup();
    const res = await s.sep6(path.replace('account=GA', `account=${s.client.publicKey()}`));
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toContain(error);
  });

  it('refuses a deposit of a disabled asset', async () => {
    const s = await transferSetup({ transfers: { depositDisabled: ['USDC'] } });
    const res = await s.sep6(deposit(s));
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toBe('USDC deposits are disabled');
  });
});

describe('SEP-6 customer info', () => {
  it('asks for the fields SEP-12 doesn’t have, then lets the deposit through', async () => {
    const s = await transferSetup({ transfers: { kycFields: ['first_name', 'last_name', 'email_address'] } });
    const first = await s.sep6(deposit(s));
    expect(first.status).toBe(403);
    expect(await first.json()).toEqual({
      type: 'non_interactive_customer_info_needed',
      fields: ['first_name', 'last_name', 'email_address'],
    });
    await call(s.app, 'PUT', '/sep12/customer', s.token, { first_name: 'Ana' });
    const second = (await (await s.sep6(deposit(s))).json()) as { fields: string[] };
    expect(second.fields).toEqual(['last_name', 'email_address']);
    await call(s.app, 'PUT', '/sep12/customer', s.token, PERSON);
    expect((await s.sep6(deposit(s))).status).toBe(200);
  });

  it('says pending while SEP-12 is still processing the customer', async () => {
    const s = await transferSetup({
      transfers: { kycFields: ['first_name'] },
      kyc: defaultKycRules({ processingSeconds: 120 }),
    });
    await call(s.app, 'PUT', '/sep12/customer', s.token, PERSON);
    const res = await s.sep6(deposit(s));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ type: 'customer_info_status', status: 'pending', eta: 120 });
  });

  it('says denied for a rejected customer', async () => {
    const s = await transferSetup({
      kyc: defaultKycRules({ outcome: { status: 'REJECTED', message: 'no' } }),
    });
    await call(s.app, 'PUT', '/sep12/customer', s.token, PERSON);
    const res = await s.sep6(deposit(s));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ type: 'customer_info_status', status: 'denied' });
  });

  it('asks mid-flow through pending_customer_info_update, and carries on once SEP-12 has it', async () => {
    const s = await transferSetup({ transfers: { infoUpdateFields: ['birth_date', 'address'] } });
    const { id } = (await (await s.sep6(deposit(s))).json()) as { id: string };
    expect(await s.transaction('sep6', id)).toMatchObject({
      status: 'pending_customer_info_update',
      required_customer_info_updates: ['birth_date', 'address'],
      required_info_message: expect.stringContaining('birth_date, address'),
    });
    await call(s.app, 'PUT', '/sep12/customer', s.token, {
      ...PERSON,
      birth_date: '1990-01-01',
      address: '1 Rizal Ave',
    });
    const tx = s.transfers.byId(id)!;
    s.advance(1);
    expect(tx.history.map((h) => h.status)).toEqual([
      'pending_user_transfer_start',
      'pending_anchor',
      'pending_customer_info_update',
      'pending_anchor',
      'pending_stellar',
      'completed',
    ]);
  });
});

describe('SEP-6 GET /withdraw', () => {
  it('gives the account and memo to pay, and completes once paid', async () => {
    const s = await transferSetup();
    const res = await s.sep6('withdraw?asset_code=USDC&funding_method=bank_account&amount=40');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; account_id: string; memo: string; memo_type: string };
    expect(body).toMatchObject({
      account_id: config.receivingAccount,
      memo_type: 'id',
      memo: expect.stringMatching(/^\d+$/),
    });
    expect((await s.transaction('sep6', body.id)).status).toBe('pending_user_transfer_start');
    const paid = await s.pay(body.memo, '40');
    expect(await paid.json()).toMatchObject({ outcome: 'matched' });
    expect(await s.transaction('sep6', body.id)).toMatchObject({
      status: 'completed',
      withdraw_memo: body.memo,
      amount_in: '40',
    });
  });

  it('takes the amount that arrives when none was asked for', async () => {
    const s = await transferSetup();
    const body = (await (await s.sep6('withdraw?asset_code=USDC&type=bank_account')).json()) as {
      id: string;
      memo: string;
    };
    await s.pay(body.memo, '12.5');
    expect(await s.transaction('sep6', body.id)).toMatchObject({ status: 'completed', amount_in: '12.5' });
  });

  it.each([
    ['withdraw?asset_code=USDC', 'funding_method is required'],
    ['withdraw?asset_code=USDC&funding_method=cash', 'funding_method must be one of bank_account'],
    ['withdraw?asset_code=USDC&funding_method=bank_account&amount=20000', 'amount must be between'],
  ])('refuses %s with 400', async (path, error) => {
    const s = await transferSetup();
    const res = await s.sep6(path);
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toContain(error);
  });
});

describe('SEP-6 GET /transaction and /transactions', () => {
  it('reads one and lists them, only the wallet’s own', async () => {
    const s = await transferSetup();
    const { id } = (await (await s.sep6(deposit(s))).json()) as { id: string };
    expect((await s.transaction('sep6', id)).id).toBe(id);
    const list = (await (await s.sep6('transactions?asset_code=USDC')).json()) as {
      transactions: { id: string }[];
    };
    expect(list.transactions.map((t) => t.id)).toEqual([id]);
    expect((await call(s.app, 'GET', `/sep24/transaction?id=${id}`, s.token)).status).toBe(404);
    expect((await s.sep6('transactions')).status).toBe(400);
  });
});

describe('SEP-6 discovery and the call log', () => {
  it('is in stellar.toml as TRANSFER_SERVER and recorded as SEP-6', async () => {
    const calls = new MemoryCallStore();
    const app = createApp({ config, calls });
    const toml = await (await app.request('/.well-known/stellar.toml')).text();
    expect(toml).toContain('TRANSFER_SERVER="https://acme.prova.test/sep6"');
    await app.request('/sep6/info');
    expect(calls.list()[0]).toMatchObject({ sep: 'SEP-6', path: '/sep6/info' });
  });
});
