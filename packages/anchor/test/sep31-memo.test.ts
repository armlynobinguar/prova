import { describe, expect, it } from 'vitest';
import { isIdMemo, newIdMemo } from '../src/sep31/memo.ts';

describe('newIdMemo', () => {
  it('makes uint64 ID memos', () => {
    for (let i = 0; i < 50; i++) expect(isIdMemo(newIdMemo(() => false))).toBe(true);
  });

  it('never hands out a memo that is taken', () => {
    const seq = ['0000000000000001', '0000000000000002'];
    expect(
      newIdMemo(
        (m) => m === '1',
        () => seq.shift()!,
      ),
    ).toBe('2');
  });

  it('skips 0, which wallets show as no memo', () => {
    const seq = ['0000000000000000', '00000000000000ff'];
    expect(
      newIdMemo(
        () => false,
        () => seq.shift()!,
      ),
    ).toBe('255');
  });

  it('gives up rather than loop forever', () => {
    expect(() => newIdMemo(() => true)).toThrow(/free ID memo/);
  });
});

describe('isIdMemo', () => {
  it('accepts uint64 decimals only', () => {
    expect(isIdMemo('18446744073709551615')).toBe(true);
    expect(isIdMemo('18446744073709551616')).toBe(false);
    expect(isIdMemo('12a')).toBe(false);
    expect(isIdMemo('')).toBe(false);
  });
});
