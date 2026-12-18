import { describe, expect, it } from 'vitest';
import { hrefOf, parseRoute, type Route } from '../src/route.ts';

describe('routes', () => {
  it.each<Route>([
    { page: 'runs' },
    { page: 'run', id: '20261217T060000000Z-a1b2c3', scenario: null },
    { page: 'run', id: '20261217T060000000Z-a1b2c3', scenario: 'sep10.jwt-expires' },
    { page: 'compare', before: 'r1', after: 'r2' },
    { page: 'scenarios' },
    { page: 'editor', from: null },
    { page: 'editor', from: 'custom.slow-kyc' },
    { page: 'settings' },
    { page: 'callbacks' },
  ])('reads back the link it makes: %j', (route) => {
    expect(parseRoute(hrefOf(route))).toEqual(route);
  });

  it('opens the runs for anything it doesn’t know', () => {
    for (const hash of ['', '#', '#/', '#/runs', '#/runs/', '#/weather', '#/compare/r1'])
      expect(parseRoute(hash)).toEqual({ page: 'runs' });
  });

  it('survives a broken escape', () => {
    expect(parseRoute('#/runs/%zz')).toEqual({ page: 'run', id: '%zz', scenario: null });
  });
});
