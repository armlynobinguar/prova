import { describe, expect, it } from 'vitest';
import { keepAnswer, keepBody } from '../src/calls/body.ts';

describe('keepBody', () => {
  it('keeps short bodies as they are, and nothing for an empty one', () => {
    expect(keepBody('{"a":1}')).toBe('{"a":1}');
    expect(keepBody('')).toBeNull();
  });

  it('cuts long bodies and shows that it did', () => {
    const kept = keepBody('x'.repeat(10_000))!;
    expect(kept).toHaveLength(8 * 1024 + 1);
    expect(kept.endsWith('…')).toBe(true);
  });
});

describe('keepAnswer', () => {
  it('leaves the SEP-10 token out', () => {
    expect(keepAnswer('/auth', '{"token":"eyJ.secret.sig"}')).toBe('{"token":"[token left out]"}');
  });

  it('keeps every other answer, the challenge and errors included', () => {
    expect(keepAnswer('/auth', '{"transaction":"AAAA"}')).toBe('{"transaction":"AAAA"}');
    expect(keepAnswer('/auth', 'not json')).toBe('not json');
    expect(keepAnswer('/sep38/quote', '{"id":"q"}')).toBe('{"id":"q"}');
  });
});
