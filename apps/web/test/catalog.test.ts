import type { CatalogEntry } from '@prova/runner/dashboard';
import { describe, expect, it } from 'vitest';
import { countLine, groupScenarios } from '../src/model/catalog.ts';

const entry = (id: string, group: string, custom = false): CatalogEntry => ({
  id,
  code: 'S10',
  group,
  name: id,
  does: 'd',
  expect: 'e',
  custom,
  story: [],
  source: { id, code: 'S10', group, name: id, does: 'd', expect: 'e', steps: [] },
});

describe('the scenario catalog', () => {
  it('groups in order, with the newest verdict on each', () => {
    const groups = groupScenarios(
      [entry('a.one', 'Auth'), entry('k.one', 'KYC'), entry('a.two', 'Auth')],
      [
        {
          id: 'a.two',
          code: 'S10',
          name: 'a.two',
          verdict: 'refused',
          reason: 'r',
          runId: 'r1',
          runNumber: 1,
        },
      ],
    );
    expect(groups.map((g) => [g.name, g.scenarios.map((s) => [s.id, s.latest?.verdict ?? null])])).toEqual([
      [
        'Auth',
        [
          ['a.one', null],
          ['a.two', 'refused'],
        ],
      ],
      ['KYC', [['k.one', null]]],
    ]);
  });

  it('counts yours apart', () => {
    expect(countLine([entry('a.one', 'A')])).toBe('1 scenario');
    expect(countLine([entry('a.one', 'A'), entry('a.two', 'A'), entry('c.x', 'Y', true)])).toBe(
      '2 scenarios and 1 of yours',
    );
  });
});
