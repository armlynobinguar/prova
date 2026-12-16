import { describe, expect, it } from 'vitest';
import { bearerOf, claimsOf, redact } from '../src/shared/token.ts';

const part = (v: unknown) => btoa(JSON.stringify(v)).replace(/=+$/, '');
const token = `${part({ alg: 'HS256' })}.${part({ sub: 'G1', exp: 9, iat: 1, iss: 'x' })}.c2lnbmF0dXJl`;

describe('claimsOf', () => {
  it('reads the claims the checks use, and only those', () => {
    expect(claimsOf(token)).toEqual({ sub: 'G1', exp: 9, iat: 1 });
  });
  it.each(['', 'opaque', 'a.b.c', `${part({})}.${part(3)}.x`])('is null for %j', (t) => {
    expect(claimsOf(t)).toBeNull();
  });
});

describe('bearerOf', () => {
  it('takes the token whatever the case of the scheme', () => {
    expect(bearerOf('bearer abc')).toBe('abc');
    expect(bearerOf('Basic abc')).toBeNull();
    expect(bearerOf(null)).toBeNull();
  });
});

describe('redact', () => {
  it('takes signatures and secret seeds out of nested bodies, and leaves the rest', () => {
    const seed = `S${'A'.repeat(55)}`;
    const out = redact({ token, deep: [{ seed }], amount: '100', n: 1, none: null });
    expect(JSON.stringify(out)).not.toContain('c2lnbmF0dXJl');
    expect(JSON.stringify(out)).not.toContain(seed);
    expect(out).toMatchObject({ amount: '100', n: 1, none: null });
  });
});
