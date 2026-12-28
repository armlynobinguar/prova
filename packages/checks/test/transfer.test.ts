import { describe, expect, it } from 'vitest';
import type { SepCall } from '../src/call.ts';
import { Judge } from '../src/index.ts';

const TOML = [
  'NETWORK_PASSPHRASE="Test SDF Network ; September 2015"',
  'TRANSFER_SERVER="https://a.test/sep6"',
  'TRANSFER_SERVER_SEP0024="https://a.test/sep24"',
  'KYC_SERVER="https://a.test/sep12"',
].join('\n');
const INFO = {
  deposit: { USDC: { enabled: false, min_amount: 1, max_amount: 50 } },
  withdraw: { USDC: { enabled: true, min_amount: 1, max_amount: 50 } },
};

let n = 0;
const call = (over: Partial<SepCall>): SepCall => ({
  id: `t${++n}`,
  at: n * 2000,
  ms: 5,
  method: 'GET',
  url: 'https://a.test/sep6/info',
  sep: 'SEP-6',
  route: 'info',
  status: 200,
  bearer: true,
  claims: null,
  requestBody: null,
  responseBody: null,
  ...over,
});

/** A judge that has read the toml and both /info answers. */
function ready() {
  const j = new Judge();
  j.add(
    call({ url: 'https://a.test/.well-known/stellar.toml', sep: 'SEP-1', route: 'toml', responseBody: TOML }),
  );
  j.add(call({ responseBody: INFO }));
  j.add(call({ url: 'https://a.test/sep24/info', sep: 'SEP-24', responseBody: INFO }));
  return j;
}

const ids = (checks: { id: string; ok: boolean | null }[]) => checks.map((c) => `${c.id}:${c.ok}`);

describe('SEP-24 checks', () => {
  it('holds the interactive request to /info and the toml', () => {
    const j = ready();
    const checks = j.add(
      call({
        method: 'POST',
        url: 'https://a.test/sep24/transactions/withdraw/interactive',
        sep: 'SEP-24',
        route: 'interactive',
        requestBody: { asset_code: 'USDC', amount: '80' },
        responseBody: {
          type: 'interactive_customer_info_needed',
          url: 'https://a.test/sep24/interactive?token=x',
          id: '1',
        },
      }),
    );
    expect(ids(checks)).toEqual(
      expect.arrayContaining(['endpoint:true', 'token:true', 'amount:false', 'interactive:null']),
    );
  });

  it('refuses a deposit /info says is disabled, and a request without a token', () => {
    const j = ready();
    const checks = j.add(
      call({
        method: 'POST',
        url: 'https://a.test/sep24/transactions/deposit/interactive',
        sep: 'SEP-24',
        route: 'interactive',
        bearer: false,
        requestBody: { asset_code: 'USDC' },
      }),
    );
    expect(ids(checks)).toEqual(expect.arrayContaining(['enabled:false', 'token:false']));
  });

  it('says what an expired popup means', () => {
    const checks = ready().add(
      call({
        url: 'https://a.test/sep24/interactive?token=x',
        sep: 'SEP-24',
        route: 'interactive/page',
        status: 403,
      }),
    );
    expect(checks.find((c) => c.id === 'page')?.text).toMatch(/ask for a new one/);
    expect(checks.some((c) => c.id === 'token')).toBe(false);
  });

  it('refuses polling a transaction after it is final', () => {
    const j = ready();
    const poll = (status: string) =>
      j.add(
        call({
          url: 'https://a.test/sep24/transaction?id=42',
          sep: 'SEP-24',
          route: 'transaction',
          responseBody: { transaction: { id: '42', status } },
        }),
      );
    expect(poll('pending_anchor').find((c) => c.id === 'status')?.ok).toBeNull();
    poll('expired');
    expect(poll('expired').find((c) => c.id === 'final')).toMatchObject({ ok: false });
  });

  it('tells the wallet to pay a waiting withdrawal, and holds the payment to its memo', () => {
    const j = ready();
    const status = j.add(
      call({
        url: 'https://a.test/sep24/transaction?id=7',
        sep: 'SEP-24',
        route: 'transaction',
        responseBody: {
          transaction: {
            id: '7',
            status: 'pending_user_transfer_start',
            withdraw_memo: '99',
            withdraw_memo_type: 'id',
            withdraw_anchor_account: 'GA',
            amount_in: '10',
          },
        },
      }),
    );
    expect(status.find((c) => c.id === 'status')?.text).toMatch(/withdraw_memo/);
    const pay = j.add(
      call({
        method: 'POST',
        url: 'https://a.test/_prova/payments',
        sep: 'SEP-31',
        route: 'payment',
        requestBody: { to: 'GA', amount: '10', memo: '98' },
      }),
    );
    expect(ids(pay)).toEqual(expect.arrayContaining(['amount:true', 'memo:false', 'destination:true']));
  });

  it('wants asset_code on GET /transactions', () => {
    const checks = ready().add(
      call({ url: 'https://a.test/sep24/transactions', sep: 'SEP-24', route: 'transactions' }),
    );
    expect(ids(checks)).toContain('asset:false');
  });
});

describe('SEP-6 checks', () => {
  it('wants account on a deposit and funding_method on a withdrawal', () => {
    const j = ready();
    expect(
      ids(j.add(call({ url: 'https://a.test/sep6/deposit?asset_code=USDC', route: 'deposit', status: 400 }))),
    ).toEqual(expect.arrayContaining(['account:false', 'enabled:false']));
    expect(
      ids(j.add(call({ url: 'https://a.test/sep6/withdraw?asset_code=USDC', route: 'withdraw' }))),
    ).toContain('funding_method:false');
  });

  it('follows non_interactive_customer_info_needed through SEP-12', () => {
    const j = ready();
    const url = 'https://a.test/sep6/withdraw?asset_code=USDC&funding_method=bank_account';
    const asked = j.add(
      call({
        url,
        route: 'withdraw',
        status: 403,
        responseBody: {
          type: 'non_interactive_customer_info_needed',
          fields: ['first_name', 'email_address'],
        },
      }),
    );
    expect(asked.find((c) => c.id === 'customer')?.text).toBe(
      'Send first_name, email_address through SEP-12, then ask again',
    );
    expect(
      j.add(call({ url: `${url}&x=1`, route: 'withdraw' })).find((c) => c.id === 'needs-info'),
    ).toMatchObject({
      ok: false,
      text: 'The anchor still needs first_name, email_address: send them through SEP-12 first',
    });
  });

  it('strikes asking again once SEP-12 has the fields', () => {
    const j = ready();
    const url = 'https://a.test/sep6/withdraw?asset_code=USDC&funding_method=bank_account';
    j.add(
      call({
        url,
        route: 'withdraw',
        status: 403,
        responseBody: { type: 'non_interactive_customer_info_needed', fields: ['first_name'] },
      }),
    );
    j.add(
      call({
        method: 'PUT',
        url: 'https://a.test/sep12/customer',
        sep: 'SEP-12',
        route: 'customer',
        status: 202,
        requestBody: { first_name: 'Ana' },
        responseBody: { id: 'c1' },
      }),
    );
    expect(
      j.add(call({ url: `${url}&again=1`, route: 'withdraw' })).find((c) => c.id === 'needs-info')?.ok,
    ).toBe(true);
  });

  it('counts a 403 authentication_required as a refused token', () => {
    const j = ready();
    const claims = { sub: 'GA', iat: 1, exp: 2 } as SepCall['claims'];
    j.add(
      call({
        url: 'https://a.test/sep6/transactions?asset_code=USDC',
        route: 'transactions',
        status: 403,
        claims,
        responseBody: { type: 'authentication_required' },
      }),
    );
    const again = j.add(
      call({ url: 'https://a.test/sep6/transactions?asset_code=USDC&x', route: 'transactions', claims }),
    );
    expect(again.find((c) => c.id === 'token')).toMatchObject({ ok: false });
  });
});
