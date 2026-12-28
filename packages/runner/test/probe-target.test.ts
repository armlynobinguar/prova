import { describe, expect, it } from 'vitest';
import { isAllowedUrl, parseTarget, TargetError } from '../src/probe/target.ts';

describe('parseTarget', () => {
  it('reads a bare home domain as https', () => {
    const t = parseTarget('testanchor.stellar.org');
    expect(t.origin).toBe('https://testanchor.stellar.org');
    expect(t.homeDomain).toBe('testanchor.stellar.org');
    expect(t.tomlUrl).toBe('https://testanchor.stellar.org/.well-known/stellar.toml');
    expect(t.local).toBe(false);
  });

  it('reads a URL, and the toml’s own URL, as the same anchor', () => {
    expect(parseTarget('https://anchor.example.com/').tomlUrl).toBe(
      'https://anchor.example.com/.well-known/stellar.toml',
    );
    expect(parseTarget('https://anchor.example.com/.well-known/stellar.toml').origin).toBe(
      'https://anchor.example.com',
    );
  });

  it('allows plain http on this machine only', () => {
    const t = parseTarget('localhost:8080');
    expect(t.origin).toBe('http://localhost:8080');
    expect(t.homeDomain).toBe('localhost:8080');
    expect(t.local).toBe(true);
    expect(parseTarget('http://127.0.0.1:9000').local).toBe(true);
    expect(() => parseTarget('http://anchor.example.com')).toThrow(TargetError);
    expect(() => parseTarget('ftp://anchor.example.com')).toThrow(/https/);
    expect(() => parseTarget('')).toThrow(/Name the anchor/);
  });
});

describe('isAllowedUrl', () => {
  it('takes https anywhere and http only on this machine', () => {
    expect(isAllowedUrl('https://a.example/auth')).toBe(true);
    expect(isAllowedUrl('http://localhost:8000/auth')).toBe(true);
    expect(isAllowedUrl('http://a.example/auth')).toBe(false);
    expect(isAllowedUrl('not a url')).toBe(false);
    expect(isAllowedUrl('https://user:pw@a.example/')).toBe(false);
  });
});
