import { describe, expect, it } from 'vitest';
import type { SepCall } from '../src/call.ts';
import { Judge, judge } from '../src/index.ts';

let n = 0;
const call = (over: Partial<SepCall>): SepCall => ({
  id: `c${++n}`,
  at: n * 2000,
  ms: 5,
  method: 'POST',
  url: 'https://a.test/sep38/quote',
  sep: 'SEP-38',
  route: 'quote',
  status: 201,
  bearer: true,
  claims: null,
  requestBody: { context: 'sep31', sell_asset: 'stellar:native', buy_asset: 'iso4217:PHP', sell_amount: '1' },
  responseBody: null,
  ...over,
});

function unsent(over: Partial<SepCall>) {
  const { id, at, method, url, sep, route, bearer, claims, requestBody } = call(over);
  return { id, at, method, url, sep, route, bearer, claims, requestBody };
}

describe('Judge', () => {
  it('says the same of calls one at a time as of all of them at once', () => {
    const calls = [call({}), call({ bearer: false, status: 403 }), call({ status: 503 })];
    const one = new Judge();
    expect(calls.map((c) => one.add(c))).toEqual(judge(calls).map((j) => j.checks));
  });

  it('judges a request before it is sent, without claiming it had an answer', () => {
    const ahead = new Judge().ahead(unsent({ bearer: false }));
    expect(ahead.find((c) => c.id === 'token')).toMatchObject({ ok: false });
    expect(ahead.some((c) => c.id === 'answer')).toBe(false);
  });

  it('holds no short wait against a request nobody has sent yet', () => {
    const j = new Judge();
    const sent = call({ status: 503 });
    j.add(sent);
    const again = { ...unsent({}), at: sent.at + 10, url: sent.url };
    expect(j.ahead(again).some((c) => c.id === 'retry')).toBe(false);
    expect(j.add({ ...sent, at: sent.at + 10 }).find((c) => c.id === 'retry')).toMatchObject({ ok: false });
  });

  it('learns nothing from a request that was only looked at', () => {
    const j = new Judge();
    j.ahead(unsent({}));
    expect(j.add(call({})).some((c) => c.id === 'retry')).toBe(false);
  });
});
