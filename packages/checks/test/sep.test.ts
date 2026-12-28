import { describe, expect, it } from 'vitest';
import { endpointsOf, sepRoute } from '../src/sep.ts';

const G = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const at = (method: string, url: string, body: unknown = null, known = {}) =>
  sepRoute(method, new URL(url), body, [known]);

describe('sepRoute without a stellar.toml', () => {
  it.each([
    ['GET', 'https://a.test/.well-known/stellar.toml', null, 'SEP-1', 'toml'],
    ['GET', `https://a.test/auth?account=${G}`, null, 'SEP-10', 'auth'],
    ['POST', 'https://a.test/auth', { transaction: 'AAAA' }, 'SEP-10', 'auth'],
    ['PUT', 'https://a.test/sep12/customer', {}, 'SEP-12', 'customer'],
    ['PUT', 'https://a.test/sep12/customer/callback', {}, 'SEP-12', 'customer/callback'],
    ['POST', 'https://a.test/api/sep38/quote', {}, 'SEP-38', 'quote'],
    ['GET', 'https://a.test/sep-31/transactions/42', null, 'SEP-31', 'transaction'],
    ['PUT', 'https://a.test/sep31/transactions/42/callback', {}, 'SEP-31', 'transaction/callback'],
    ['POST', 'https://horizon.test/transactions', { tx: 'AAAA' }, 'SEP-31', 'payment'],
    ['POST', 'https://a.test/_prova/payments', { amount: '5' }, 'SEP-31', 'payment'],
    ['GET', 'https://a.test/sep24/info', null, 'SEP-24', 'info'],
    ['POST', 'https://a.test/sep24/transactions/deposit/interactive', {}, 'SEP-24', 'interactive'],
    ['POST', 'https://a.test/sep24/transactions/withdraw/interactive', {}, 'SEP-24', 'interactive'],
    ['GET', 'https://a.test/sep24/interactive?token=x', null, 'SEP-24', 'interactive/page'],
    ['GET', 'https://a.test/sep24/transaction?id=1', null, 'SEP-24', 'transaction'],
    ['GET', 'https://a.test/sep-24/transactions?asset_code=USDC', null, 'SEP-24', 'transactions'],
    ['GET', 'https://a.test/sep6/deposit?asset_code=USDC', null, 'SEP-6', 'deposit'],
    ['GET', 'https://a.test/api/sep6/withdraw', null, 'SEP-6', 'withdraw'],
    ['GET', 'https://a.test/sep6/transaction?id=1', null, 'SEP-6', 'transaction'],
  ])('%s %s is recognised', (method, url, body, sep, route) => {
    expect(at(method, url, body)).toEqual({ sep, route });
  });

  it.each([
    ['POST', 'https://app.test/auth', { email: 'a@b.c', password: 'x' }],
    ['GET', 'https://app.test/auth?next=/home', null],
    ['GET', 'https://app.test/api/users', null],
    ['POST', 'https://bank.test/transactions', { amount: '5' }],
    ['GET', 'https://horizon.test/transactions', null],
  ])('%s %s is the app’s own business', (method, url, body) => {
    expect(at(method, url, body)).toBeNull();
  });
});

describe('sepRoute with one', () => {
  const known = endpointsOf({
    WEB_AUTH_ENDPOINT: 'https://api.a.test/v2/login/',
    KYC_SERVER: 'https://kyc.a.test',
    DIRECT_PAYMENT_SERVER: 'https://api.a.test/v2/send',
  });

  it('finds TRANSFER_SERVER and TRANSFER_SERVER_SEP0024 wherever they are', () => {
    const transfers = endpointsOf({
      TRANSFER_SERVER: 'https://t.a.test/v1',
      TRANSFER_SERVER_SEP0024: 'https://t.a.test/v1/interactive/',
    });
    expect(at('GET', 'https://t.a.test/v1/interactive/info', null, transfers)).toEqual({
      sep: 'SEP-24',
      route: 'info',
    });
    expect(at('GET', 'https://t.a.test/v1/deposit', null, transfers)).toEqual({
      sep: 'SEP-6',
      route: 'deposit',
    });
  });

  it('finds endpoints on whatever paths the anchor chose', () => {
    expect(at('POST', 'https://api.a.test/v2/login', {}, known)).toEqual({ sep: 'SEP-10', route: 'auth' });
    expect(at('GET', 'https://kyc.a.test/customer?id=1', null, known)?.route).toBe('customer');
    expect(at('POST', 'https://api.a.test/v2/send/transactions', {}, known)?.route).toBe('transactions');
  });

  it('doesn’t claim a path that only starts the same', () => {
    expect(at('GET', 'https://api.a.test/v2/sending', null, known)).toBeNull();
    expect(at('GET', 'https://api.a.test/v2/login/help', null, known)).toBeNull();
  });
});
