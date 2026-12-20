import { describe, expect, it } from 'vitest';
import { closest } from '../src/closest.ts';
import { runApp, scenarioIds } from '../src/suite.ts';
import { demoApp } from '../src/demo/app.ts';

describe('closest', () => {
  const ids = scenarioIds();
  it.each([
    ['sep10.jwt', 'sep10.jwt-expires'],
    ['sep31.refnud', 'sep31.refund'],
    ['refund', 'sep31.refund'],
    ['SEP1.TOML', 'sep1.toml'],
    ['sep38.quote-expired', 'sep38.quote-expires'],
  ])('takes %s for %s', (typed, meant) => expect(closest(typed, ids)).toBe(meant));

  it('says nothing when nothing is close', () => {
    expect(closest('weather', ids)).toBeNull();
    expect(closest('x', [])).toBeNull();
  });
});

it('a run of a scenario that isn’t there names the one that is', async () => {
  await expect(runApp(demoApp(), { only: ['sep31.refnud'] })).rejects.toThrow(
    'No scenario called sep31.refnud. Did you mean sep31.refund?',
  );
  await expect(runApp(demoApp(), { only: ['weather'] })).rejects.toThrow(
    /^No scenario called weather\. Known: sep1/,
  );
});
