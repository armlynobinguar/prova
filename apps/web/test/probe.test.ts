import { describe, expect, it } from 'vitest';
import type { RunReport } from '@prova/runner';
import { probeOf, sides } from '../src/model/probe.ts';

const run: RunReport = {
  version: 1,
  app: 'demo',
  startedAt: '',
  durationMs: 0,
  struck: 0,
  refused: 0,
  results: [],
};

describe('probeOf', () => {
  it('is null for a run of an app', () => expect(probeOf(run)).toBeNull());

  it('reads the probe of a real anchor', () => {
    const probe = {
      target: 'a.example',
      homeDomain: 'a.example',
      tomlUrl: 'https://a.example/.well-known/stellar.toml',
      signingKey: null,
      account: 'GA',
      unchecked: [{ id: 'sep10.expired', reason: 'too long' }],
      stopped: null,
    };
    expect(probeOf({ ...run, probe } as RunReport)).toMatchObject({
      homeDomain: 'a.example',
      unchecked: [{ id: 'sep10.expired' }],
      stopped: null,
    });
  });

  it('ignores a probe field that isn’t one', () => {
    expect(probeOf({ ...run, probe: 'yes' } as unknown as RunReport)).toBeNull();
  });
});

describe('sides', () => {
  it('names what each side does', () => {
    expect(sides(null)).toEqual({ does: 'The anchor', expect: 'A good app' });
    expect(sides(probeOf({ ...run, probe: { unchecked: [] } } as unknown as RunReport))).toEqual({
      does: 'Prova',
      expect: 'A compliant anchor',
    });
  });
});
