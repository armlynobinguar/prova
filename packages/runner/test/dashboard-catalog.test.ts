import { describe, expect, it } from 'vitest';
import { catalogOf, describeAction } from '../src/dashboard/catalog.ts';

describe('the scenario catalog', () => {
  it('lists the 14 core scenarios with their steps in words', () => {
    const { scenarios, broken } = catalogOf();
    expect(scenarios).toHaveLength(14);
    expect(broken).toEqual([]);
    const jwt = scenarios.find((s) => s.id === 'sep10.jwt-expires')!;
    expect(jwt).toMatchObject({ custom: false, code: 'S10', group: 'Auth · SEP-10' });
    expect(jwt.story).toEqual([
      { name: 'Tokens last 60 s', when: 'on start', did: ['auth.jwtTtlSeconds = 60'] },
    ]);
    expect(jwt.source.steps).toHaveLength(1);
  });

  it('puts yours after the core ones', () => {
    const { scenarios } = catalogOf([
      {
        id: 'custom.late',
        code: 'S31',
        group: 'Your scenarios',
        name: 'Late outage',
        does: 'goes down on the 2nd POST',
        expect: 'retries',
        checkAs: 'sep31.anchor-5xx',
        steps: [
          {
            name: 'Down',
            when: { on: 'request', path: '/sep31/transactions', method: 'post', nth: 2 },
            do: [{ outage: { seconds: 20 } }],
          },
        ],
      },
    ]);
    expect(scenarios.at(-1)).toMatchObject({
      id: 'custom.late',
      custom: true,
      checkAs: 'sep31.anchor-5xx',
      story: [
        {
          name: 'Down',
          when: 'on the 2nd POST /sep31/transactions',
          did: ['outage: 503 on every SEP route for 20 s'],
        },
      ],
    });
  });

  it('says actions the way the run log does', () => {
    expect(
      describeAction({ set: 'kyc', to: { processingSeconds: 5, outcome: { status: 'ACCEPTED' } } }),
    ).toEqual(['kyc.processingSeconds = 5', 'kyc.outcome = {"status":"ACCEPTED"}']);
    expect(describeAction({ outage: { seconds: 3, paths: ['/sep31'], status: 502 } })).toEqual([
      'outage: 502 on /sep31 for 3 s',
    ]);
  });
});
