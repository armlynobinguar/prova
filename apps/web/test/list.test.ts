import { describe, expect, it } from 'vitest';
import { commitLabel, coverage, filterRuns, sourceLabel } from '../src/model/list.ts';
import { summary } from './fixtures.ts';

const commit = { sha: '1a2b3c4d5e6f', branch: 'main', dirty: false };

describe('filterRuns', () => {
  const runs = [
    summary(3, { 'sep1.toml': true }, { source: 'ci' }),
    summary(2, { 'sep1.toml': false }),
    summary(1, { 'sep1.toml': true }),
  ];
  it.each([
    ['all', [3, 2, 1]],
    ['refused', [2]],
    ['ci', [3]],
  ] as const)('%s', (filter, numbers) => {
    expect(filterRuns(runs, filter).map((r) => r.number)).toEqual(numbers);
  });
});

describe('labels', () => {
  it('says what a run covered', () => {
    expect(coverage(summary(1, { 'sep1.toml': true, 'sep31.refund': true }))).toBe('2 scenarios');
    expect(coverage(summary(1, { 'sep10.a': true, 'sep10.b': true }))).toBe('Auth · 2 scenarios');
    expect(coverage(summary(1, { 'sep31.refund': true }))).toBe('sep31.refund');
    expect(coverage(summary(1, {}))).toBe('No scenarios');
  });

  it('says where it came from', () => {
    expect(sourceLabel({ source: 'ci', commit })).toBe('CI · main');
    expect(sourceLabel({ source: 'cli', commit: null })).toBe('Terminal');
    expect(commitLabel(commit)).toBe('1a2b3c4');
    expect(commitLabel({ ...commit, dirty: true })).toBe('1a2b3c4+');
    expect(commitLabel(null)).toBe('—');
  });
});
