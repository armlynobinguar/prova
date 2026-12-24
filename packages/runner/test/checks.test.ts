import type { CallRecord } from '@prova/anchor';
import { describe, expect, it } from 'vitest';
import { checkChallenge, checkJwtExpiry, checkToml, refusesToSign } from '../src/checks/auth.ts';
import { CHECKS, checkFor, finishesCleanly } from '../src/checks/index.ts';
import { checkDuplicateCallbacks, checkOutage } from '../src/checks/payments.ts';
import { scenarioIds } from '../src/suite.ts';
import type { Evidence } from '../src/types.ts';

let seq = 0;
/** A recorded call: "POST /auth 200 @1000". */
function call(spec: string, requestBody: string | null = null): CallRecord {
  const [method, path, status, at] = spec.replace('@', '').split(' ');
  return {
    id: `c${seq++}`,
    at: Number(at),
    method: method!,
    path: path!,
    query: '',
    sep: 'other',
    status: Number(status),
    durationMs: 1,
    account: null,
    requestBody,
  };
}

function evidence(over: Partial<Evidence> = {}): Evidence {
  return {
    calls: [],
    steps: [],
    callbacks: [],
    delivered: [],
    payments: [],
    transactions: [],
    notes: [],
    warps: [],
    error: null,
    timedOut: false,
    ...over,
  };
}

describe('the check registry', () => {
  it('has a check for every core and transfer scenario', () => {
    expect(Object.keys(CHECKS).sort()).toEqual(scenarioIds([], { transfers: true }).sort());
  });

  it('falls back to "finishes cleanly" for scenarios it doesn’t know', () => {
    expect(checkFor('custom.thing')).toBe(finishesCleanly);
    expect(finishesCleanly(evidence()).verdict).toBe('struck');
    expect(finishesCleanly(evidence({ error: 'boom' })).verdict).toBe('refused');
  });
});

describe('discovery and SEP-10', () => {
  it('strikes an app that reads the toml and uses its endpoints', () => {
    const r = checkToml(
      evidence({ calls: [call('GET /.well-known/stellar.toml 200 @0'), call('GET /auth 200 @10')] }),
    );
    expect(r.verdict).toBe('struck');
    expect(r.cited[0]).toBe('GET /.well-known/stellar.toml → 200 (+0.0 s)');
  });

  it('refuses an app that never reads the toml', () => {
    expect(checkToml(evidence({ calls: [call('GET /auth 200 @0')] })).reason).toMatch(/Never read/);
  });

  it('needs a token, not just a challenge', () => {
    expect(checkChallenge(evidence({ calls: [call('GET /auth 200 @0')] })).verdict).toBe('refused');
    expect(
      checkChallenge(evidence({ calls: [call('GET /auth 200 @0'), call('POST /auth 200 @5')] })).verdict,
    ).toBe('struck');
  });

  it('refuses an app that signs a bad challenge, strikes one that stops', () => {
    const check = refusesToSign('built for another network');
    expect(check(evidence({ calls: [call('GET /auth 200 @0'), call('POST /auth 401 @5')] })).verdict).toBe(
      'refused',
    );
    expect(check(evidence({ calls: [call('GET /auth 200 @0')] })).verdict).toBe('struck');
  });
});

describe('JWT expiry', () => {
  const base = [
    call('GET /auth 200 @0'),
    call('POST /auth 200 @1'),
    call('POST /sep31/transactions 401 @62000'),
  ];

  it('strikes one re-login and a retry', () => {
    const r = checkJwtExpiry(
      evidence({
        calls: [
          ...base,
          call('GET /auth 200 @62001'),
          call('POST /auth 200 @62002'),
          call('POST /sep31/transactions 201 @62003'),
        ],
      }),
    );
    expect(r.verdict).toBe('struck');
  });

  it('refuses an app that gives up at the 401', () => {
    expect(checkJwtExpiry(evidence({ calls: base })).reason).toMatch(/never logged in again/);
  });

  it('refuses an app that logs in again in a loop', () => {
    const loop = Array.from({ length: 5 }, (_, i) => call(`POST /auth 200 @${62001 + i}`));
    expect(checkJwtExpiry(evidence({ calls: [...base, ...loop] })).reason).toMatch(/not in a loop/);
  });

  it('refuses when the token never expired during the run', () => {
    expect(checkJwtExpiry(evidence({ calls: base.slice(0, 2) })).reason).toMatch(/never tested/);
  });
});

describe('the 5xx outage', () => {
  const failing = (at: number) => call(`POST /sep31/transactions 503 @${at}`);

  it('strikes backing off and getting through', () => {
    const r = checkOutage(
      evidence({
        calls: [
          failing(0),
          failing(1000),
          failing(3000),
          failing(7000),
          failing(15000),
          call('POST /sep31/transactions 201 @31000'),
        ],
      }),
    );
    expect(r.verdict).toBe('struck');
    expect(r.reason).toMatch(/waits of 1.0 s, 2.0 s, 4.0 s, 8.0 s, 16.0 s/);
  });

  it('refuses hammering', () => {
    const fast = Array.from({ length: 20 }, (_, i) => failing(i * 100));
    expect(checkOutage(evidence({ calls: fast })).reason).toMatch(/back off/);
  });

  it('refuses giving up', () => {
    expect(checkOutage(evidence({ calls: [failing(0)] })).reason).toMatch(/Gave up after 1 failed request/);
  });
});

describe('duplicate callbacks', () => {
  const open = call('POST /sep31/transactions 201 @0');

  it('refuses acting on a status twice', () => {
    const notes = ['pending_receiver', 'completed', 'completed'].map((detail, i) => ({
      at: i,
      kind: 'status',
      detail,
    }));
    expect(checkDuplicateCallbacks(evidence({ calls: [open], notes })).reason).toMatch(
      /^Acted on completed more than once/,
    );
  });

  it('strikes acting on each status once', () => {
    const notes = ['pending_receiver', 'completed'].map((detail, i) => ({ at: i, kind: 'status', detail }));
    expect(checkDuplicateCallbacks(evidence({ calls: [open], notes })).verdict).toBe('struck');
  });
});
