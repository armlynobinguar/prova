import { describe, expect, it } from 'vitest';
import { anchorUrl, patternFor } from '../src/shared/anchor-url.ts';
import { isSepCall, MAX_BODY } from '../src/shared/call.ts';
import { readConfig } from '../src/shared/config.ts';
import { call } from './world.ts';

describe('anchorUrl', () => {
  it.each([
    ['localhost:8080', 'http://localhost:8080'],
    [' http://localhost:8080/auth ', 'http://localhost:8080'],
    ['prova.example.com/', 'https://prova.example.com'],
  ])('%j → %s', (typed, url) => expect(anchorUrl(typed)).toBe(url));
  it.each(['', 'ftp://x.test', 'javascript:alert(1)', 'http://'])('refuses %j', (typed) => {
    expect(anchorUrl(typed)).toBeNull();
  });
  it('makes a match pattern without the port, which Chrome refuses', () => {
    expect(patternFor('http://localhost:3000')).toBe('http://localhost/*');
  });
});

describe('isSepCall', () => {
  const good = call({ sep: 'SEP-1', route: 'toml' });
  it('takes a call with the right shape', () => expect(isSepCall(good)).toBe(true));
  it.each([
    ['a made-up SEP', { sep: 'SEP-99' }],
    ['a URL that isn’t one', { url: 'nope' }],
    ['a status in words', { status: '200' }],
    ['a method with markup', { method: '<b>' }],
    ['a huge body', { responseBody: 'x'.repeat(4 * MAX_BODY) }],
  ])('refuses %s', (_why, bad) => expect(isSepCall({ ...good, ...bad })).toBe(false));
  it('refuses what isn’t an object', () => expect(isSepCall(null)).toBe(false));
});

describe('readConfig', () => {
  it('takes a config and refuses a route that isn’t a URL', () => {
    expect(readConfig({ record: true, routeTo: null, endpoints: [] })).not.toBeNull();
    expect(readConfig({ record: true, routeTo: 'x', endpoints: [] })).toBeNull();
    expect(readConfig({ record: 'yes', routeTo: null, endpoints: [] })).toBeNull();
  });
});
