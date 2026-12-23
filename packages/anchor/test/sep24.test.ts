import { describe, expect, it } from 'vitest';
import { MemoryCallStore } from '../src/calls/store.ts';
import { createApp } from '../src/app.ts';
import { call, errorOf } from './helpers.ts';
import { config, PERSON, transferSetup, USDC } from './transfer-helpers.ts';

describe('SEP-24 GET /info', () => {
  it('lists USDC for deposit and withdrawal with limits and fee, no token needed', async () => {
    const s = await transferSetup();
    const res = await s.app.request('/sep24/info');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      deposit: { USDC: { enabled: true, min_amount: 1, max_amount: 10000, fee_fixed: 0.5 } },
      withdraw: { USDC: { enabled: true, min_amount: 1, max_amount: 10000, fee_fixed: 0.5 } },
      fee: { enabled: false, description: expect.stringContaining('0.5 USDC') },
      features: { account_creation: false, claimable_balances: false },
    });
  });

  it('follows the rules: a disabled asset says enabled: false', async () => {
    const s = await transferSetup({ transfers: { withdrawDisabled: ['USDC'] } });
    const info = (await (await s.app.request('/sep24/info')).json()) as {
      withdraw: { USDC: { enabled: boolean } };
    };
    expect(info.withdraw.USDC.enabled).toBe(false);
  });
});

describe('SEP-24 POST /transactions/:kind/interactive', () => {
  it('answers 403 authentication_required without a token', async () => {
    const s = await transferSetup();
    const res = await call(s.app, 'POST', '/sep24/transactions/deposit/interactive', null, {
      asset_code: 'USDC',
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ type: 'authentication_required' });
  });

  it('opens an incomplete deposit and hands out its interactive URL', async () => {
    const s = await transferSetup();
    const { res, body } = await s.interactive('deposit', { amount: '25' });
    expect(res.status).toBe(200);
    expect(body.type).toBe('interactive_customer_info_needed');
    expect(body.url).toMatch(
      /^https:\/\/acme\.prova\.test\/sep24\/interactive\?token=[0-9a-f]{32}&transaction_id=/,
    );
    expect(await s.transaction('sep24', body.id)).toMatchObject({
      id: body.id,
      kind: 'deposit',
      status: 'incomplete',
      amount_in: '25',
      amount_in_asset: 'iso4217:USD',
      amount_out_asset: USDC,
      to: s.client.publicKey(),
      refunded: false,
    });
  });

  it('accepts multipart form data, as the SEP allows', async () => {
    const s = await transferSetup();
    const form = new FormData();
    form.set('asset_code', 'USDC');
    const res = await s.app.request('/sep24/transactions/withdraw/interactive', {
      method: 'POST',
      headers: { authorization: `Bearer ${s.token}` },
      body: form,
    });
    expect(res.status).toBe(200);
  });

  it.each([
    [{}, 'asset_code is required'],
    [{ asset_code: 'EURC' }, 'asset_code EURC is not supported: Prova moves USDC'],
    [{ asset_code: 'USDC', asset_issuer: 'GXXX' }, 'asset_issuer must be'],
    [{ asset_code: 'USDC', amount: '0.5' }, 'amount must be between 1 and 10000'],
    [{ asset_code: 'USDC', account: 'nope' }, 'account must be a Stellar account'],
    [{ asset_code: 'USDC', memo_type: 'return' }, 'memo_type must be id, text or hash'],
    [{ asset_code: 'USDC', on_change_callback: 'ftp://x' }, 'on_change_callback must be http or https'],
  ])('refuses %j with 400', async (body, error) => {
    const s = await transferSetup();
    const res = await call(s.app, 'POST', '/sep24/transactions/deposit/interactive', s.token, body);
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toContain(error);
  });

  it('refuses a deposit of a disabled asset', async () => {
    const s = await transferSetup({ transfers: { depositDisabled: ['USDC'] } });
    const { res, body } = await s.interactive('deposit');
    expect(res.status).toBe(400);
    expect(body.error).toBe('USDC deposits are disabled');
  });
});

describe('SEP-24 interactive page', () => {
  it('asks for the amount, name and email, then waits for the funds', async () => {
    const s = await transferSetup();
    const { body } = await s.interactive('deposit');
    const page = await s.app.request(body.url);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toMatch(/text\/html/);
    const html = await page.text();
    expect(s.stepOf(html)).toBe('details');
    for (const name of ['amount', 'first_name', 'last_name', 'email_address'])
      expect(html).toContain(`name="${name}"`);
    const done = await s.submit(s.tokenOf(body.url), { amount: '40', ...PERSON });
    expect(s.stepOf(await done.text())).toBe('done');
  });

  it('shows the form again with the problem when the amount is out of range', async () => {
    const s = await transferSetup({ transfers: { maxAmount: '50' } });
    const { body } = await s.interactive('withdraw');
    const res = await s.submit(s.tokenOf(body.url), { amount: '80', ...PERSON });
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(s.stepOf(html)).toBe('details');
    expect(html).toContain('amount must be between 1 and 50');
    expect((await s.transaction('sep24', body.id)).status).toBe('incomplete');
  });

  it('asks for more on a second screen when the rules want it', async () => {
    const s = await transferSetup({ transfers: { pageFields: ['birth_date'] } });
    const { body } = await s.interactive('deposit');
    const token = s.tokenOf(body.url);
    const second = await s.submit(token, { amount: '40', ...PERSON });
    const html = await second.text();
    expect(s.stepOf(html)).toBe('more-info');
    expect(html).toContain('name="birth_date"');
    expect(s.stepOf(await (await s.app.request(body.url)).text())).toBe('more-info');
    const done = await s.submit(token, { birth_date: '1990-01-01' });
    expect(s.stepOf(await done.text())).toBe('done');
  });

  it('refuses a link opened after it expired', async () => {
    const s = await transferSetup({ transfers: { interactiveTtlSeconds: 5 } });
    const { body } = await s.interactive('deposit');
    s.advance(5);
    const res = await s.app.request(body.url);
    expect(res.status).toBe(403);
    expect(s.stepOf(await res.text())).toBe('link-expired');
  });

  it('expires a transaction the user abandons, and says so on the page', async () => {
    const s = await transferSetup({ transfers: { incompleteTtlSeconds: 60 } });
    const { body } = await s.interactive('deposit');
    s.advance(60);
    expect(await s.transaction('sep24', body.id)).toMatchObject({
      status: 'expired',
      message: 'The user never finished the interactive flow',
    });
    const res = await s.submit(s.tokenOf(body.url), { amount: '10', ...PERSON });
    expect(res.status).toBe(410);
    expect(s.stepOf(await res.text())).toBe('expired');
  });

  it('can’t be used twice, and knows nothing of a made-up token', async () => {
    const s = await transferSetup();
    const { body } = await s.interactive('deposit');
    await s.submit(s.tokenOf(body.url), { amount: '10', ...PERSON });
    expect((await s.app.request(body.url)).status).toBe(404);
    expect((await s.app.request('/sep24/interactive?token=abc')).status).toBe(404);
  });

  it('escapes what the user typed', async () => {
    const s = await transferSetup();
    const { body } = await s.interactive('deposit');
    const html = await (await s.submit(s.tokenOf(body.url), { amount: '1', first_name: '<b>x</b>' })).text();
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<b>x</b>');
  });

  it('serves more_info_url', async () => {
    const s = await transferSetup();
    const { body } = await s.interactive('deposit');
    const tx = await s.transaction('sep24', body.id);
    const res = await s.app.request(tx.more_info_url);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('incomplete');
  });
});

describe('SEP-24 withdrawal', () => {
  it('gives the account and memo to pay, and completes once paid', async () => {
    const s = await transferSetup();
    const { body } = await s.interactive('withdraw');
    await s.submit(s.tokenOf(body.url), { amount: '30', ...PERSON });
    const waiting = await s.transaction('sep24', body.id);
    expect(waiting).toMatchObject({
      status: 'pending_user_transfer_start',
      kind: 'withdrawal',
      withdraw_anchor_account: config.receivingAccount,
      withdraw_memo_type: 'id',
      amount_in: '30',
      amount_out: '29.5',
      from: s.client.publicKey(),
    });
    const paid = await s.pay(waiting.withdraw_memo!, '30');
    expect(await paid.json()).toMatchObject({ outcome: 'matched', transactionId: body.id });
    expect(await s.transaction('sep24', body.id)).toMatchObject({
      status: 'completed',
      stellar_transaction_id: expect.any(String),
      external_transaction_id: expect.stringMatching(/^prova-payout-/),
    });
  });

  it('fails a withdrawal paid with the wrong amount', async () => {
    const s = await transferSetup();
    const { body } = await s.interactive('withdraw');
    await s.submit(s.tokenOf(body.url), { amount: '30', ...PERSON });
    const { withdraw_memo } = await s.transaction('sep24', body.id);
    const paid = await s.pay(withdraw_memo!, '29');
    expect(await paid.json()).toMatchObject({ outcome: 'mismatched' });
    expect(await s.transaction('sep24', body.id)).toMatchObject({
      status: 'error',
      message: 'Paid 29, but the transaction expects 30',
    });
  });

  it('leaves it waiting when the memo is wrong', async () => {
    const s = await transferSetup();
    const { body } = await s.interactive('withdraw');
    await s.submit(s.tokenOf(body.url), { amount: '30', ...PERSON });
    const paid = await s.pay('123', '30');
    expect(await paid.json()).toMatchObject({ outcome: 'unmatched' });
    expect((await s.transaction('sep24', body.id)).status).toBe('pending_user_transfer_start');
  });
});

describe('SEP-24 GET /transaction and /transactions', () => {
  it('finds a transaction by id, stellar_transaction_id or external_transaction_id', async () => {
    const s = await transferSetup();
    const { body } = await s.interactive('withdraw');
    await s.submit(s.tokenOf(body.url), { amount: '30', ...PERSON });
    const { withdraw_memo } = await s.transaction('sep24', body.id);
    await s.pay(withdraw_memo!, '30');
    const tx = await s.transaction('sep24', body.id);
    for (const q of [
      `stellar_transaction_id=${tx.stellar_transaction_id}`,
      `external_transaction_id=${tx.external_transaction_id}`,
    ]) {
      const res = await call(s.app, 'GET', `/sep24/transaction?${q}`, s.token);
      expect(((await res.json()) as { transaction: { id: string } }).transaction.id).toBe(body.id);
    }
  });

  it('answers 400 with nothing to look up, 404 for a stranger’s or unknown id, 403 without a token', async () => {
    const s = await transferSetup();
    const { body } = await s.interactive('deposit');
    expect((await call(s.app, 'GET', '/sep24/transaction', s.token)).status).toBe(400);
    expect((await call(s.app, 'GET', '/sep24/transaction?id=nope', s.token)).status).toBe(404);
    expect((await call(s.app, 'GET', `/sep24/transaction?id=${body.id}`, null)).status).toBe(403);
    // A SEP-24 transaction isn't a SEP-6 one.
    expect((await call(s.app, 'GET', `/sep6/transaction?id=${body.id}`, s.token)).status).toBe(404);
  });

  it('lists the wallet’s transactions newest first, filtered and paged', async () => {
    const s = await transferSetup();
    const a = (await s.interactive('deposit')).body.id;
    s.advance(1);
    const b = (await s.interactive('withdraw')).body.id;
    s.advance(1);
    const c = (await s.interactive('deposit')).body.id;
    const list = async (q: string) =>
      (
        (await (await call(s.app, 'GET', `/sep24/transactions?${q}`, s.token)).json()) as {
          transactions: { id: string }[];
        }
      ).transactions.map((t) => t.id);
    expect(await list('asset_code=USDC')).toEqual([c, b, a]);
    expect(await list('asset_code=USDC&kind=deposit')).toEqual([c, a]);
    expect(await list('asset_code=USDC&limit=1')).toEqual([c]);
    expect(await list(`asset_code=USDC&paging_id=${c}`)).toEqual([b, a]);
    expect(await list(`asset_code=USDC&no_older_than=${new Date(s.now() - 1000).toISOString()}`)).toEqual([
      c,
      b,
    ]);
  });

  it.each([
    ['', 'asset_code is required'],
    ['asset_code=USDC&kind=swap', 'kind must be deposit or withdrawal'],
    ['asset_code=USDC&limit=0', 'limit must be a positive whole number'],
    ['asset_code=USDC&no_older_than=yesterday', 'no_older_than must be'],
  ])('refuses ?%s', async (q, error) => {
    const s = await transferSetup();
    const res = await call(s.app, 'GET', `/sep24/transactions?${q}`, s.token);
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toContain(error);
  });
});

describe('SEP-24 discovery and the call log', () => {
  it('is in stellar.toml as TRANSFER_SERVER_SEP0024 and recorded as SEP-24', async () => {
    const calls = new MemoryCallStore();
    const app = createApp({ config, calls });
    const toml = await (await app.request('/.well-known/stellar.toml')).text();
    expect(toml).toContain('TRANSFER_SERVER_SEP0024="https://acme.prova.test/sep24"');
    await app.request('/sep24/info');
    expect(calls.list()[0]).toMatchObject({ sep: 'SEP-24', path: '/sep24/info', status: 200 });
  });
});
