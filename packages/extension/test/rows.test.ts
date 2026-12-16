import { describe, expect, it } from 'vitest';
import { badgeFor } from '../src/background/badge.ts';
import { headline } from '../src/log/headline.ts';
import { readLog } from '../src/log/rows.ts';
import { ANCHOR, call } from './world.ts';

const status = (at: number, value: string) =>
  call({
    sep: 'SEP-31',
    route: 'transaction',
    at,
    url: `${ANCHOR}/sep31/transactions/t1`,
    responseBody: { transaction: { id: 't1', status: value } },
  });

describe('readLog', () => {
  const log = readLog([
    status(1000, 'pending_sender'),
    status(3000, 'pending_receiver'),
    status(5000, 'refunded'),
    ...Array.from({ length: 38 }, (_, i) => status(7000 + i * 2000, 'refunded')),
  ]);

  it('folds good polls into one line and the ones past a final status into another', () => {
    expect(log.rows.map((r) => [r.title, r.count, r.ok])).toEqual([
      ['Status read', 3, true],
      ['Polling after a final status', 38, false],
    ]);
  });
  it('keeps the newest word on each check', () => {
    expect(log.rows[0]?.checks.find((c) => c.id === 'status')?.text).toBe('status = refunded');
  });
  it('counts calls and problems, and marks each SEP', () => {
    expect(headline(log)).toBe('41 SEP calls, 1 problem.');
    expect(log.marks.map((m) => `${m.code} ${m.state}`)).toEqual([
      'S1 none',
      'S10 none',
      'S12 none',
      'S38 none',
      'S31 refused',
    ]);
  });
  it('says when a call was refused or got no answer', () => {
    const quote = { sep: 'SEP-38', route: 'quote', method: 'POST' } as const;
    const rows = readLog([call({ ...quote, status: 400 }), call({ ...quote, status: 0, error: 'x' })]).rows;
    expect(rows.map((r) => [r.title, r.status])).toEqual([
      ['Firm quote: refused', '400'],
      ['Firm quote: no answer', 'failed'],
    ]);
  });
  it('puts calls back in order when they were reported out of it', () => {
    const rows = readLog([status(9000, 'completed'), status(1000, 'pending_sender')]).rows;
    expect(rows[0]).toMatchObject({ count: 2, ok: true });
  });
});

it('badges the problems, a tick, or nothing', () => {
  expect(badgeFor({ calls: 0, problems: 0 }).text).toBe('');
  expect(badgeFor({ calls: 3, problems: 0 }).text).toBe('✓');
  expect(badgeFor({ calls: 9, problems: 2 })).toMatchObject({ text: '2', title: /2 problems/ });
  expect(badgeFor({ calls: 900, problems: 200 }).text).toBe('99+');
});
