import { describe, expect, it } from 'vitest';
import type { RunEvent } from '../src/model/events.ts';
import { foldRows } from '../src/model/fold.ts';

const call = (key: string, title: string, status = '200') =>
  ({ key, kind: 'call', title, status, record: { method: title.split(' ')[0] } }) as RunEvent;
const shape = (events: RunEvent[], cited: string[] = []) =>
  foldRows(events, new Set(cited)).map((r) => r.events.map((e) => e.key).join(''));

describe('foldRows', () => {
  it('folds the same poll made in a row', () => {
    const poll = 'GET /sep31/transactions/1';
    expect(shape([call('a', 'POST /auth'), call('b', poll), call('c', poll), call('d', poll)])).toEqual([
      'a',
      'bcd',
    ]);
  });

  it('keeps apart other paths, other statuses and anything in between', () => {
    const poll = 'GET /a';
    const note = { key: 'n', kind: 'note', title: 'GET /a', status: '200' } as RunEvent;
    expect(
      shape([call('a', poll), call('b', 'GET /b'), call('c', poll), call('d', poll, '503')]),
    ).toHaveLength(4);
    expect(shape([call('a', poll), note, call('b', poll)])).toEqual(['a', 'n', 'b']);
  });

  it('never folds writes: sending twice is worth seeing', () => {
    expect(shape([call('a', 'POST /auth'), call('b', 'POST /auth')])).toEqual(['a', 'b']);
  });

  it('keeps cited polls apart from the rest', () => {
    expect(shape([call('a', 'GET /a'), call('b', 'GET /a'), call('c', 'GET /a')], ['b', 'c'])).toEqual([
      'a',
      'bc',
    ]);
  });
});
