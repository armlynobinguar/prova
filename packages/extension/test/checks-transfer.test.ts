import { describe, expect, it } from 'vitest';
import { judge } from '../src/checks/index.ts';
import { ANCHOR, call, checksOf } from './world.ts';

const USDC = 'stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const customer = (id: string, status: string, over = {}) =>
  call({
    sep: 'SEP-12',
    route: 'customer',
    url: `${ANCHOR}/sep12/customer?id=${id}`,
    responseBody: { id, status },
    ...over,
  });
const quote = (over = {}, requestBody: object = {}) =>
  call({
    sep: 'SEP-38',
    route: 'quote',
    method: 'POST',
    url: `${ANCHOR}/sep38/quote`,
    status: 201,
    requestBody: {
      context: 'sep31',
      sell_asset: USDC,
      buy_asset: 'iso4217:PHP',
      sell_amount: '100',
      ...requestBody,
    },
    responseBody: { id: 'q1', sell_amount: '100.00', expires_at: '2100-01-01T00:00:00Z', ...over },
  });
const open = (over = {}) =>
  call({
    sep: 'SEP-31',
    route: 'transactions',
    method: 'POST',
    url: `${ANCHOR}/sep31/transactions`,
    status: 201,
    requestBody: {
      amount: '100',
      asset_code: 'USDC',
      sender_id: 's',
      receiver_id: 'r',
      quote_id: 'q1',
      ...over,
    },
    responseBody: { id: 't1', stellar_account_id: 'GA', stellar_memo_type: 'id', stellar_memo: '7' },
  });
const people = () => [customer('s', 'ACCEPTED'), customer('r', 'ACCEPTED')];

describe('SEP-12 checks', () => {
  const asked = customer('s', 'NEEDS_INFO', {
    responseBody: {
      id: 's',
      status: 'NEEDS_INFO',
      fields: { birth_date: {}, address: {}, nickname: { optional: true } },
    },
  });
  const put = (fields: object) =>
    call({
      sep: 'SEP-12',
      route: 'customer',
      method: 'PUT',
      url: `${ANCHOR}/sep12/customer`,
      requestBody: { id: 's', ...fields },
      responseBody: { id: 's' },
    });

  it('holds the next PUT to what NEEDS_INFO asked for', () => {
    expect(checksOf(judge([asked, put({ birth_date: 'x' })]), 'customer')['needs-info']).toMatchObject({
      ok: false,
      text: 'The anchor still needs address',
    });
    expect(
      checksOf(judge([asked, put({ birth_date: 'x', address: 'y' })]), 'customer')['needs-info']?.ok,
    ).toBe(true);
  });
  it('says what each status asks of the app', () => {
    expect(checksOf(judge([asked]), 'customer').status?.text).toContain('birth_date, address');
    expect(checksOf(judge([customer('s', 'REJECTED')]), 'customer').status?.text).toContain(
      'tell the user why',
    );
  });
});

describe('SEP-38 checks', () => {
  it('wants context, real assets and one amount', () => {
    const good = checksOf(judge([quote()]), 'quote');
    expect(Object.values(good).every((c) => c.ok !== false)).toBe(true);
    const bad = checksOf(
      judge([quote({}, { context: undefined, sell_asset: 'USDC', buy_amount: '5' })]),
      'quote',
    );
    expect([bad.context?.ok, bad.sell_asset?.ok, bad.amount?.ok]).toEqual([false, false, false]);
  });
});

describe('opening a SEP-31 transaction', () => {
  it('is happy with accepted people and a live quote for the same amount', () => {
    const checks = checksOf(judge([...people(), quote(), open()]), 'transactions');
    expect(Object.values(checks).filter((c) => c.ok === false)).toEqual([]);
  });
  it('spots an expired quote, a different amount and a quote spent twice', () => {
    const expired = quote({ expires_at: '1970-01-01T00:00:01Z' });
    expect(checksOf(judge([...people(), expired, open()]), 'transactions').quote?.ok).toBe(false);
    const off = checksOf(judge([...people(), quote(), open({ amount: '90' })]), 'transactions');
    expect(off['quote-amount']?.text).toBe('amount is 90, but the quote sells 100.00');
    const twice = checksOf(judge([...people(), quote(), open(), open()]), 'transactions');
    expect(twice['quote-once']?.ok).toBe(false);
  });
  it('spots a rejected receiver and a bad amount, and only notes strangers', () => {
    const rejected = [customer('s', 'ACCEPTED'), customer('r', 'REJECTED')];
    expect(checksOf(judge([...rejected, open()]), 'transactions').receiver_id?.ok).toBe(false);
    expect(checksOf(judge([open()]), 'transactions').parties?.ok).toBeNull();
    for (const amount of ['0', '-5', '1.12345678', 'ten'])
      expect(checksOf(judge([open({ amount })]), 'transactions').amount?.ok).toBe(false);
  });
});
