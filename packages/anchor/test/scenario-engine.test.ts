import { describe, expect, it } from 'vitest';
import { defaultFaultRules } from '../src/faults/rules.ts';
import { ScenarioEngine } from '../src/scenarios/engine.ts';
import type { Levers, Scenario } from '../src/scenarios/types.ts';
import { defaultAuthRules } from '../src/sep10/rules.ts';
import { defaultKycRules } from '../src/sep12/rules.ts';
import { defaultSep31Rules } from '../src/sep31/rules.ts';
import { marketFromConfig } from '../src/sep38/market.ts';
import { defaultTransferRules } from '../src/transfer/rules.ts';
import { testConfig } from './helpers.ts';

const T0 = Date.parse('2026-12-11T00:00:00Z');

const SCENARIOS: Scenario[] = [
  {
    id: 'test.steps',
    code: 'S31',
    group: 'Test',
    name: 'Every kind of step',
    does: 'changes things',
    expect: 'copes',
    steps: [
      { name: 'short tokens', when: { on: 'start' }, do: [{ set: 'auth', to: { jwtTtlSeconds: 60 } }] },
      {
        name: 'second quote fails',
        when: { on: 'request', path: '/sep38/quote', method: 'POST', nth: 2 },
        do: [{ outage: { seconds: 10, paths: ['/sep38'] } }],
      },
      {
        name: 'refund after payment',
        when: { on: 'status', status: 'pending_receiver' },
        do: [{ set: 'sep31', to: { payout: { status: 'refunded', message: 'r' } } }],
      },
      {
        name: 'late reject',
        when: { on: 'after', seconds: 30 },
        do: [{ set: 'kyc', to: { outcome: { status: 'REJECTED', message: 'late' } } }],
      },
    ],
  },
  {
    id: 'test.other',
    code: 'S1',
    group: 'Test',
    name: 'Other',
    does: '',
    expect: '',
    steps: [{ name: 'decline', when: { on: 'start' }, do: [{ set: 'sep31', to: { callbackCopies: 2 } }] }],
  },
];

function setup() {
  let clock = T0;
  const levers: Levers = {
    auth: defaultAuthRules(),
    kyc: defaultKycRules(),
    market: marketFromConfig(testConfig()),
    sep31: defaultSep31Rules(),
    faults: defaultFaultRules(),
    transfers: defaultTransferRules(),
  };
  const engine = new ScenarioEngine(levers, () => clock, SCENARIOS);
  return { engine, levers, advance: (s: number) => (clock += s * 1000) };
}

describe('ScenarioEngine', () => {
  it('fires start steps at once and logs them', () => {
    const { engine, levers } = setup();
    const active = engine.start('test.steps');
    expect(levers.auth.jwtTtlSeconds).toBe(60);
    expect(active.fired).toEqual(['short tokens']);
    expect(engine.log()).toEqual([
      {
        scenario: 'test.steps',
        step: 'short tokens',
        at: T0,
        trigger: 'on start',
        did: ['auth.jwtTtlSeconds = 60'],
      },
    ]);
  });

  it('fires request steps on the nth match, before that request is answered', () => {
    const { engine, levers } = setup();
    engine.start('test.steps');
    engine.onRequest('POST', '/sep38/quote');
    expect(levers.faults.outage).toBeNull();
    engine.onRequest('POST', '/sep38/quote');
    expect(levers.faults.outage).toEqual({ paths: ['/sep38'], status: 503, until: T0 + 10_000 });
  });

  it('fires status steps and timers once each', () => {
    const { engine, levers, advance } = setup();
    engine.start('test.steps');
    engine.onStatus('pending_receiver');
    expect(levers.sep31.payout.status).toBe('refunded');
    levers.sep31.payout = { status: 'completed' };
    engine.onStatus('pending_receiver');
    expect(levers.sep31.payout.status).toBe('completed');

    advance(29);
    engine.tick();
    expect(levers.kyc.outcome.status).toBe('ACCEPTED');
    advance(1);
    engine.tick();
    expect(levers.kyc.outcome.status).toBe('REJECTED');
    expect(engine.active!.fired).toEqual(['short tokens', 'refund after payment', 'late reject']);
  });

  it('puts every rule back on stop', () => {
    const { engine, levers } = setup();
    engine.start('test.steps');
    engine.onStatus('pending_receiver');
    engine.stop();
    expect(levers.auth.jwtTtlSeconds).toBe(24 * 60 * 60);
    expect(levers.sep31.payout).toEqual({ status: 'completed' });
    expect(engine.active).toBeNull();
  });

  it('stops the running scenario before starting another, keeping the log', () => {
    const { engine, levers } = setup();
    engine.start('test.steps');
    engine.start('test.other');
    expect(levers.auth.jwtTtlSeconds).toBe(24 * 60 * 60);
    expect(levers.sep31.callbackCopies).toBe(2);
    expect(engine.log().map((r) => r.scenario)).toEqual(['test.steps', 'test.other']);
    engine.clearLog();
    expect(engine.log()).toEqual([]);
  });

  it('does nothing without a running scenario, and refuses unknown ids', () => {
    const { engine, levers } = setup();
    engine.onStatus('pending_receiver');
    engine.tick();
    engine.stop();
    expect(levers.sep31.payout.status).toBe('completed');
    expect(() => engine.start('nope')).toThrow('No scenario called nope');
  });
});
