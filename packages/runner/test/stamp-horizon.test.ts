import { describe, expect, it } from 'vitest';
import { Horizon, type Fetch } from '../src/stamp/horizon.ts';

/** A fetch that answers from a map of "METHOD url" to [status, body], and keeps what it was asked. */
function horizon(answers: Record<string, [number, unknown]>) {
  const asked: { url: string; init?: RequestInit | undefined }[] = [];
  const fetch: Fetch = async (url, init) => {
    asked.push({ url, init });
    const [status, body] = answers[`${init?.method ?? 'GET'} ${url}`] ?? [404, { status: 404 }];
    return new Response(JSON.stringify(body), { status });
  };
  return { h: new Horizon({ horizonUrl: 'https://h.test/', friendbotUrl: 'https://fb.test', fetch }), asked };
}

describe('Horizon', () => {
  it('reads an account’s sequence, or null for a new account', async () => {
    const { h } = horizon({ 'GET https://h.test/accounts/GA': [200, { sequence: '42' }] });
    expect(await h.sequence('GA')).toBe('42');
    expect(await h.sequence('GB')).toBeNull();
  });

  it('funds an account with Friendbot', async () => {
    const { h, asked } = horizon({ 'GET https://fb.test/?addr=GA': [200, {}] });
    await h.fund('GA');
    expect(asked[0]!.url).toBe('https://fb.test/?addr=GA');
    await expect(h.fund('GB')).rejects.toThrow(/Friendbot answered 404/);
  });

  it('submits a transaction as a form, and says why Horizon refused one', async () => {
    const { h, asked } = horizon({ 'POST https://h.test/transactions': [200, { hash: 'abc', ledger: 7 }] });
    expect(await h.submit('AAA+/=')).toEqual({ hash: 'abc', ledger: 7 });
    expect(asked[0]!.init?.body).toBe('tx=AAA%2B%2F%3D');
    const refused = horizon({
      'POST https://h.test/transactions': [400, { extras: { result_codes: { transaction: 'tx_bad_seq' } } }],
    });
    await expect(refused.h.submit('x')).rejects.toThrow('Horizon refused the stamp: tx_bad_seq');
  });

  it('reads a transaction back', async () => {
    const { h } = horizon({
      'GET https://h.test/transactions/abc': [
        200,
        {
          hash: 'abc',
          ledger: 7,
          created_at: '2026-12-18T07:00:00Z',
          successful: true,
          source_account: 'GA',
          memo_type: 'hash',
          memo: 'q83v',
        },
      ],
    });
    expect(await h.transaction('abc')).toEqual({
      hash: 'abc',
      ledger: 7,
      createdAt: '2026-12-18T07:00:00Z',
      successful: true,
      sourceAccount: 'GA',
      memoType: 'hash',
      memo: 'q83v',
    });
    expect(await h.transaction('nope')).toBeNull();
  });

  it('says when Horizon can’t be reached', async () => {
    const h = new Horizon({
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });
    await expect(h.sequence('GA')).rejects.toThrow(/Couldn’t reach horizon-testnet\.stellar\.org/);
  });
});
