import { describe, expect, it } from 'vitest';
import { describeTrigger, fires, underPath } from '../src/scenarios/triggers.ts';

const seen = () => ({ count: 0 });

describe('scenario triggers', () => {
  it('fires start, status and timer triggers on their own happenings only', () => {
    expect(fires({ on: 'start' }, { kind: 'start' }, seen())).toBe(true);
    expect(fires({ on: 'start' }, { kind: 'tick', elapsedMs: 0 }, seen())).toBe(false);
    expect(
      fires({ on: 'status', status: 'completed' }, { kind: 'status', status: 'completed' }, seen()),
    ).toBe(true);
    expect(fires({ on: 'status', status: 'completed' }, { kind: 'status', status: 'error' }, seen())).toBe(
      false,
    );
    expect(fires({ on: 'after', seconds: 60 }, { kind: 'tick', elapsedMs: 59_999 }, seen())).toBe(false);
    expect(fires({ on: 'after', seconds: 60 }, { kind: 'tick', elapsedMs: 60_000 }, seen())).toBe(true);
  });

  it('fires a request trigger on the nth matching request', () => {
    const t = { on: 'request' as const, path: '/sep31/transactions', method: 'post', nth: 2 };
    const s = seen();
    const post = { kind: 'request' as const, method: 'POST', path: '/sep31/transactions' };
    expect(fires(t, { kind: 'request', method: 'GET', path: '/sep31/transactions/abc' }, s)).toBe(false);
    expect(fires(t, post, s)).toBe(false);
    expect(fires(t, post, s)).toBe(true);
    expect(fires(t, post, s)).toBe(false);
  });

  it('matches whole path segments', () => {
    expect(underPath('/sep31/transactions', '/sep31')).toBe(true);
    expect(underPath('/sep31', '/sep31')).toBe(true);
    expect(underPath('/sep310', '/sep31')).toBe(false);
    expect(underPath('/auth', '/')).toBe(true);
  });

  it('describes each trigger for the log', () => {
    expect(describeTrigger({ on: 'start' })).toBe('on start');
    expect(describeTrigger({ on: 'request', path: '/sep31/transactions', method: 'post' })).toBe(
      'on the 1st POST /sep31/transactions',
    );
    expect(describeTrigger({ on: 'request', path: '/sep38/quote', nth: 2 })).toBe('on the 2nd /sep38/quote');
    expect(describeTrigger({ on: 'request', path: '/x', nth: 11 })).toBe('on the 11th /x');
    expect(describeTrigger({ on: 'status', status: 'pending_receiver' })).toBe(
      'when a transaction is pending_receiver',
    );
    expect(describeTrigger({ on: 'after', seconds: 30 })).toBe('30 s after start');
  });
});
