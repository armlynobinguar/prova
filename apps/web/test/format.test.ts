import { describe, expect, it } from 'vitest';
import { ago, duration, offset, pretty, shorten } from '../src/ui/format.ts';

describe('times', () => {
  it('reads offsets and durations', () => {
    expect(offset(61_040)).toBe('+61.0 s');
    expect(duration(412)).toBe('0.4 s');
    expect(duration(108_000)).toBe('1 m 48 s');
    expect(duration(119_900)).toBe('2 m 00 s');
  });

  it('says how long ago, then gives the date', () => {
    const now = Date.parse('2026-12-17T12:00:00Z');
    expect(ago('2026-12-17T11:59:30Z', now)).toBe('just now');
    expect(ago('2026-12-17T11:55:00Z', now)).toBe('5 minutes ago');
    expect(ago('2026-12-17T09:00:00Z', now)).toBe('3 hours ago');
    expect(ago('2026-12-16T11:00:00Z', now)).toBe('yesterday');
    expect(ago('2026-11-02T12:00:00Z', now)).toBe('Nov 2, 2026');
    // A clock a little behind the one that made the run.
    expect(ago('2026-12-17T12:00:05Z', now)).toBe('just now');
  });
});

describe('text', () => {
  it('indents JSON and leaves the rest alone', () => {
    expect(pretty('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(pretty('{"a":"cut sho…')).toBe('{"a":"cut sho…');
  });

  it('shortens ids and accounts', () => {
    expect(shorten('GET /sep31/transactions/3f2b8c1e-1111-4222-8333-444455556666')).toBe(
      'GET /sep31/transactions/3f2b8c1e…',
    );
    expect(shorten('GET /auth?account=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5')).toBe(
      'GET /auth?account=GBBD47…FLA5',
    );
  });
});
