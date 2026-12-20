import { expect, it } from 'vitest';
import { titleOf } from '../src/model/title.ts';
import { parseRoute } from '../src/route.ts';

it.each([
  ['', 'Runs · Prova'],
  ['#/scenarios', 'Scenarios · Prova'],
  ['#/editor', 'Editor · Prova'],
  ['#/settings', 'Settings · Prova'],
  ['#/callbacks', 'Callbacks · Prova'],
])('names %s', (hash, title) => expect(titleOf(parseRoute(hash), {})).toBe(title));

it('names a run and a comparison by number, when they are there', () => {
  expect(titleOf(parseRoute('#/runs/a'), { open: 3 })).toBe('Run 3 · Prova');
  expect(titleOf(parseRoute('#/runs/gone'), {})).toBe('No such run · Prova');
  expect(titleOf(parseRoute('#/compare/a/b'), { pair: [2, 3] })).toBe('Run 2 → 3 · Prova');
});
