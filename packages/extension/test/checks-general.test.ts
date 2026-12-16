import { describe, expect, it } from 'vitest';
import { judge } from '../src/checks/index.ts';
import { ANCHOR, call, checksOf } from './world.ts';

const TOML = [
  'NETWORK_PASSPHRASE="Test SDF Network ; September 2015"',
  `WEB_AUTH_ENDPOINT="${ANCHOR}/auth"`,
  `KYC_SERVER="${ANCHOR}/sep12"`,
].join('\n');
const toml = call({
  sep: 'SEP-1',
  route: 'toml',
  at: 1,
  url: `${ANCHOR}/.well-known/stellar.toml`,
  responseBody: TOML,
});
const customer = (over = {}) =>
  call({ sep: 'SEP-12', route: 'customer', url: `${ANCHOR}/sep12/customer?id=1`, ...over });

describe('endpoints', () => {
  it('praises the toml’s endpoint and refuses one written into the app', () => {
    expect(checksOf(judge([toml, customer()]), 'customer').endpoint?.ok).toBe(true);
    const wrong = customer({ url: `${ANCHOR}/old/sep12/customer` });
    expect(checksOf(judge([toml, wrong]), 'customer').endpoint).toMatchObject({
      ok: false,
      text: `stellar.toml says KYC_SERVER is ${ANCHOR}/sep12`,
    });
  });
  it('only notes it when no toml was read', () => {
    expect(checksOf(judge([customer()]), 'customer').endpoint?.ok).toBeNull();
  });
});

describe('tokens', () => {
  it('refuses a call without one', () => {
    expect(checksOf(judge([customer({ bearer: false, claims: null })]), 'customer').token?.ok).toBe(false);
  });
  it('lets a 401 happen once, and refuses the same token after it', () => {
    const judged = judge([customer({ status: 401 }), customer({ status: 401 })]);
    expect(judged[0]?.checks.find((c) => c.id === 'token')?.ok).toBe(true);
    expect(judged[1]?.checks.find((c) => c.id === 'token')?.text).toContain('already refused');
  });
  it('is happy again with a new token', () => {
    const judged = judge([customer({ status: 401 }), customer({ claims: { sub: 'G1', exp: 1 } })]);
    expect(checksOf(judged, 'customer').token?.ok).toBe(true);
  });
});

describe('retries and polling', () => {
  const tries = (gap: number, first: object) =>
    checksOf(judge([customer({ at: 1000, ms: 100, ...first }), customer({ at: 1100 + gap })]), 'customer');

  it('wants a wait after a 5xx or no answer, counted from when it failed', () => {
    expect(tries(120, { status: 503 }).retry).toMatchObject({ ok: false, text: /0\.1 s after a 503/ });
    expect(tries(120, { status: 0, error: 'x' }).retry?.ok).toBe(false);
    expect(tries(1000, { status: 503 }).retry?.ok).toBe(true);
  });
  it('wants about a second between polls', () => {
    expect(tries(200, {}).polling?.ok).toBe(false);
    expect(tries(850, {}).polling?.ok).toBe(true);
  });
});

it('notes what the anchor refused without blaming the app', () => {
  const judged = judge([customer({ status: 400, responseBody: { error: 'type is unknown' } })]);
  expect(checksOf(judged, 'customer').answer).toMatchObject({
    ok: null,
    text: 'The anchor answered 400: type is unknown',
  });
});
