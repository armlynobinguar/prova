import { describe, expect, it } from 'vitest';
import { div, formatDecimal, fromInt, mul, mulDiv, parseDecimal, round } from '../src/sep38/decimal.ts';

const d = (s: string) => parseDecimal(s)!;

describe('decimal arithmetic', () => {
  it('parses plain decimals and refuses the rest', () => {
    expect(formatDecimal(d('100'))).toBe('100');
    expect(formatDecimal(d('0.50'))).toBe('0.5');
    expect(parseDecimal('-1')).toBeNull();
    expect(parseDecimal('1e3')).toBeNull();
    expect(parseDecimal('.5')).toBeNull();
    expect(parseDecimal('1.234', 2)).toBeNull();
  });

  it('multiplies and divides exactly', () => {
    expect(formatDecimal(mul(d('58.25'), d('100')))).toBe('5825');
    expect(formatDecimal(div(d('1'), d('4')))).toBe('0.25');
    expect(formatDecimal(div(d('1'), d('3')), 7)).toBe('0.3333333');
    expect(formatDecimal(mulDiv(d('10'), d('3'), d('4')))).toBe('7.5');
  });

  it('rounds down, up and half-up', () => {
    expect(formatDecimal(round(d('1.005'), 2, 'down'))).toBe('1');
    expect(formatDecimal(round(d('1.001'), 2, 'up'))).toBe('1.01');
    expect(formatDecimal(round(d('1.005'), 2))).toBe('1.01');
    expect(formatDecimal(round(d('1.004'), 2))).toBe('1');
  });

  it('formats with a cap on decimals', () => {
    expect(formatDecimal(fromInt(3))).toBe('3');
    expect(formatDecimal(d('0.017167381974'), 7)).toBe('0.0171674');
  });

  it('refuses to divide by zero', () => {
    expect(() => div(d('1'), 0n)).toThrow(RangeError);
  });
});
