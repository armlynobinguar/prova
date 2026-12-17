import { describe, expect, it } from 'vitest';
import { readCurl } from '../../src/shell/curl.ts';

const HOME = 'https://acme.prova.test';
const ALIAS = 'http://localhost:8080';
const read = (...args: string[]) => readCurl(args, HOME, ALIAS);

describe('curl', () => {
  it('reads the request, with short options joined or not', () => {
    const want = {
      method: 'PUT',
      url: `${HOME}/sep12/customer`,
      params: [],
      headers: [
        { name: 'Authorization', value: 'Bearer a:b' },
        { name: 'Content-Type', value: 'application/json' },
      ],
      body: '{"a":1}',
    };
    const auth = 'Authorization: Bearer a:b';
    const type = 'Content-Type: application/json';
    expect(
      read('-sS', '-X', 'PUT', '/sep12/customer', '-H', auth, '-H', type, '-d', '{"a":1}').draft,
    ).toEqual(want);
    expect(
      read('-XPUT', '--header', auth, `-H${type}`, '--data-raw={"a":1}', `${HOME}/sep12/customer`).draft,
    ).toEqual(want);
  });

  it('posts when there is data, and says it is a form unless told, as curl does', () => {
    const { draft } = read('/x', '-d', '{}');
    expect([draft.method, draft.headers]).toEqual([
      'POST',
      [{ name: 'Content-Type', value: 'application/x-www-form-urlencoded' }],
    ]);
    expect(read('/x', '--json', '{}').draft.headers).toEqual([
      { name: 'Content-Type', value: 'application/json' },
    ]);
    expect(read('-G', '/x?a=1', '-d', 'b=2', '-d', 'c=3').draft).toMatchObject({
      method: 'GET',
      url: `${HOME}/x?a=1&b=2&c=3`,
      body: '',
    });
  });

  it('takes the address copied code uses for this page’s anchor, and no other', () => {
    expect(read('localhost:8080/sep38/info').draft.url).toBe(`${HOME}/sep38/info`);
    expect(read('http://localhost:80801/x').draft.url).toBe('http://localhost:80801/x');
    expect(read('{{quote_server}}/info').draft.url).toBe('{{quote_server}}/info');
  });

  it('shows headers for -i', () => {
    expect(read('/x').include).toBe(false);
    expect(read('-si', '/x').include).toBe(true);
  });

  it.each([
    [[], 'needs an address'],
    [['/x', '-H'], 'needs a value'],
    [['/x', '-H', 'nope'], 'isn’t a header'],
    [['/x', '-d', '@body.json'], 'no files'],
    [['/x', '--proxy', 'y'], 'isn’t available'],
    [['/x', 'y'], 'Is a quote missing?'],
  ])('refuses %j', (args, why) => expect(() => read(...args)).toThrow(why));
});
