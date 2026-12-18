import { describe, expect, it } from 'vitest';
import { canonical, digestOf } from '../src/sign/canonical.ts';

describe('canonical', () => {
  it('sorts keys at every depth and leaves no spaces', () => {
    expect(canonical({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: 'x' } })).toBe(
      '{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}',
    );
  });

  it('leaves out what JSON leaves out', () => {
    expect(canonical({ a: undefined, b: () => 1, c: [undefined], d: new Date(0) })).toBe(
      '{"c":[null],"d":"1970-01-01T00:00:00.000Z"}',
    );
  });

  it('writes strings and numbers as JSON does', () => {
    expect(canonical({ s: 'é "q" \n', n: 1e21, f: 0.1 + 0.2 })).toBe(
      '{"f":0.30000000000000004,"n":1e+21,"s":"é \\"q\\" \\n"}',
    );
    expect(canonical(null)).toBe('null');
    expect(canonical(undefined)).toBe('null');
  });

  it('gives the same digest after a trip through a file', () => {
    const report = { results: [{ id: 'sep1.toml', verdict: 'struck', evidence: { calls: [] } }], struck: 1 };
    const read = JSON.parse(JSON.stringify(report, null, 2)) as unknown;
    expect(digestOf(read)).toBe(digestOf(report));
    expect(digestOf(report)).toMatch(/^[0-9a-f]{64}$/);
    expect(digestOf({ ...report, struck: 2 })).not.toBe(digestOf(report));
  });
});
