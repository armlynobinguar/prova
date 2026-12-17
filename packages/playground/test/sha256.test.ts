import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256 } from '../src/sha256.ts';

describe('sha256', () => {
  it.each(['', 'abc', 'Test SDF Network ; September 2015', 'é'.repeat(1000)])(
    'hashes %j as Node does, from text or bytes',
    (text) => {
      const right = createHash('sha256').update(text).digest('hex');
      expect(new sha256().update(text).digest().toString('hex')).toBe(right);
      expect(new sha256().update(new TextEncoder().encode(text)).digest().toString('hex')).toBe(right);
    },
  );

  it('takes its input in pieces', () => {
    const right = createHash('sha256').update('abc').digest('hex');
    expect(new sha256().update('a').update('bc').digest().toString('hex')).toBe(right);
  });
});
