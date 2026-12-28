import { describe, expect, it } from 'vitest';
import { defaultFaultRules } from '../src/faults/rules.ts';
import { apply, restore, snapshot } from '../src/scenarios/levers.ts';
import type { Levers } from '../src/scenarios/types.ts';
import { defaultAuthRules } from '../src/sep10/rules.ts';
import { defaultKycRules } from '../src/sep12/rules.ts';
import { defaultSep31Rules } from '../src/sep31/rules.ts';
import { marketFromConfig } from '../src/sep38/market.ts';
import { defaultTransferRules } from '../src/transfer/rules.ts';
import { testConfig } from './helpers.ts';

const T0 = Date.parse('2026-12-11T00:00:00Z');

function levers(): Levers {
  return {
    auth: defaultAuthRules(),
    kyc: defaultKycRules(),
    market: marketFromConfig(testConfig()),
    sep31: defaultSep31Rules(),
    faults: defaultFaultRules(),
    transfers: defaultTransferRules(),
  };
}

describe('scenario levers', () => {
  it('changes the live object and says what it did', () => {
    const l = levers();
    const kyc = l.kyc;
    const did = apply(l, { set: 'kyc', to: { outcome: { status: 'REJECTED', message: 'no' } } }, T0);
    expect(kyc.outcome).toEqual({ status: 'REJECTED', message: 'no' });
    expect(did).toEqual(['kyc.outcome = {"status":"REJECTED","message":"no"}']);
  });

  it('starts an outage that ends a set time from now', () => {
    const l = levers();
    expect(apply(l, { outage: { seconds: 30, paths: ['/sep31'] } }, T0)).toEqual([
      'outage: 503 on /sep31 for 30 s',
    ]);
    expect(l.faults.outage).toEqual({ paths: ['/sep31'], status: 503, until: T0 + 30_000 });
  });

  it('copies values in, so a scenario’s own data never leaks into the anchor', () => {
    const l = levers();
    const pairs: [string, string][] = [['a', 'b']];
    apply(l, { set: 'market', to: { declinedPairs: pairs } }, T0);
    pairs.push(['c', 'd']);
    expect(l.market.declinedPairs).toEqual([['a', 'b']]);
  });

  it('restores every value into the same objects', () => {
    const l = levers();
    const before = snapshot(l);
    const objects = { ...l };
    apply(l, { set: 'auth', to: { jwtTtlSeconds: 60, wrongSigningKey: true } }, T0);
    apply(l, { set: 'market', to: { declinedPairs: [['a', 'b']], quoteTtlSeconds: 5 } }, T0);
    apply(l, { outage: { seconds: 30 } }, T0);
    l.market.assets.pop();
    restore(l, before);
    expect(l).toEqual(before);
    expect(l.auth).toBe(objects.auth);
    expect(l.market).toBe(objects.market);
    expect('declinedPairs' in l.market).toBe(false);
  });

  it('can restore the same snapshot twice', () => {
    const l = levers();
    const before = snapshot(l);
    restore(l, before);
    l.sep31.callbackCopies = 2;
    restore(l, before);
    expect(l.sep31.callbackCopies).toBe(1);
  });
});
