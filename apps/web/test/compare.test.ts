import type { ScenarioResult } from '@prova/runner';
import type { StoredRun } from '@prova/runner/runs';
import { describe, expect, it } from 'vitest';
import { changeLine, compareRuns, previousRun } from '../src/model/compare.ts';
import { summary } from './fixtures.ts';

function stored(number: number, verdicts: Record<string, boolean>, over: Partial<StoredRun> = {}): StoredRun {
  const results = Object.entries(verdicts).map(
    ([id, ok]) =>
      ({
        id,
        code: 'S10',
        group: 'Auth',
        name: id,
        does: '',
        expect: '',
        verdict: ok ? 'struck' : 'refused',
        reason: ok ? 'Did it' : 'Did not',
        cited: [],
        durationMs: 1,
        virtualMs: 1,
        evidence: { calls: Array(number).fill({}) },
      }) as unknown as ScenarioResult,
  );
  return {
    version: 1,
    id: `r${number}`,
    number,
    source: 'cli',
    commit: null,
    report: { version: 1, app: 'Acme', startedAt: '', durationMs: 1, struck: 0, refused: 0, results },
    ...over,
  };
}

describe('compareRuns', () => {
  it('says what was fixed, what broke and what stayed', () => {
    const c = compareRuns(
      stored(1, { a: false, b: true, c: false, gone: true }),
      stored(2, { a: true, b: false, c: false, new: true }),
    );
    expect(c.rows.map((r) => [r.id, r.change])).toEqual([
      ['a', 'fixed'],
      ['b', 'broke'],
      ['c', 'still-refused'],
      ['new', 'only-after'],
      ['gone', 'only-before'],
    ]);
    expect(c.rows[0]).toMatchObject({ before: { calls: 1, reason: 'Did not' }, after: { calls: 2 } });
    expect([c.fixed, c.broke, c.sameApp]).toEqual([1, 1, true]);
    expect(changeLine(c)).toBe('1 fixed, 1 broke');
  });

  it('lists the settings that differ', () => {
    const c = compareRuns(
      stored(1, { a: true }, { settings: { PROVA_X: '1', PROVA_Y: '2' } }),
      stored(
        2,
        { a: true },
        { settings: { PROVA_Y: '2', PROVA_Z: '3' }, report: { ...stored(2, {}).report, app: 'Other' } },
      ),
    );
    expect(c.settings).toEqual([
      { key: 'PROVA_X', before: '1', after: null },
      { key: 'PROVA_Z', before: null, after: '3' },
    ]);
    expect(c.sameApp).toBe(false);
    expect(changeLine(c)).toBe('No verdict changed');
  });

  it('words a clean fix', () => {
    expect(changeLine(compareRuns(stored(1, { a: false }), stored(2, { a: true })))).toBe(
      '1 fixed, nothing broke',
    );
  });
});

describe('previousRun', () => {
  it('finds the newest earlier run of the app with a scenario in common', () => {
    const runs = [
      summary(4, { 'sep1.toml': true }),
      summary(3, { 'sep31.refund': true }),
      summary(2, { 'sep1.toml': false }, { app: 'Other' }),
      summary(1, { 'sep1.toml': false, 'sep31.refund': true }),
    ];
    expect(previousRun(runs, runs[0]!)?.number).toBe(1);
    expect(previousRun(runs, runs[3]!)).toBeNull();
  });
});
