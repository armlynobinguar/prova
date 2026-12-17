import { describe, expect, it } from 'vitest';
import { build, urlOf } from '../../src/bench/build.ts';
import { draftOf, requestById, type Draft } from '../../src/bench/collection.ts';
import { jsonProblem, resolveJson, tidyJson } from '../../src/bench/json.ts';

const ORIGIN = 'https://a.test';
const draft = (over: Partial<Draft> = {}): Draft => ({
  method: 'POST',
  url: '{{anchor}}/x',
  params: [],
  headers: [],
  body: '',
  ...over,
});
const values = (more: Record<string, string> = {}) => {
  const all: Record<string, string> = { anchor: ORIGIN, ...more };
  return (name: string) => all[name] ?? '';
};

describe('build', () => {
  it('builds the request a collection entry describes', () => {
    const d = draftOf(requestById('sender-status')!);
    const built = build(d, values({ kyc_server: `${ORIGIN}/sep12`, sender_id: 'a b', token: 't' }), ORIGIN);
    expect(built).toEqual({
      ok: true,
      request: {
        method: 'GET',
        url: `${ORIGIN}/sep12/customer?id=a%20b&type=sep31-sender`,
        headers: [['Authorization', 'Bearer t']],
        body: null,
      },
    });
  });

  it('names everything missing, wherever it is used', () => {
    const d = draft({
      params: [{ name: 'id', value: '{{id}}' }],
      headers: [{ name: 'Authorization', value: 'Bearer {{token}}' }],
      body: '{"q":"{{quote_id}}"}',
    });
    expect(build(d, values(), ORIGIN)).toEqual({
      ok: false,
      problem: { kind: 'missing', names: ['id', 'token', 'quote_id'] },
    });
  });

  it.each(['https://evil.test/x', 'http://a.test/x', 'https://a.test:444/x', 'https://a.test@evil.test/x'])(
    'goes to its own anchor only, not %s',
    (url) => {
      expect(build(draft({ url }), values(), ORIGIN)).toMatchObject({
        ok: false,
        problem: { kind: 'elsewhere' },
      });
    },
  );

  it('says when the URL isn’t one, or a header can’t be sent', () => {
    const problem = (d: Draft) => build(d, values(), ORIGIN);
    expect(problem(draft({ url: 'sep12/customer' }))).toMatchObject({ problem: { kind: 'url' } });
    expect(problem(draft({ headers: [{ name: 'Bad Name', value: 'x' }] }))).toMatchObject({
      problem: { kind: 'header', name: 'Bad Name' },
    });
  });

  it('sends no body with a GET, and ignores rows without a name', () => {
    const d = draft({
      method: 'GET',
      body: '{oops',
      params: [{ name: ' ', value: 'x' }],
      headers: [{ name: '', value: 'x' }],
    });
    expect(build(d, values(), ORIGIN)).toEqual({
      ok: true,
      request: { method: 'GET', url: `${ORIGIN}/x`, headers: [], body: null },
    });
  });

  it('keeps missing names readable in the URL it shows', () => {
    const d = draft({ url: '{{server}}/a', params: [{ name: 'id', value: '{{id}}' }] });
    expect(urlOf(d, values()).text).toBe('{{server}}/a?id={{id}}');
    const more = draft({ url: `${ORIGIN}/a?x=1`, params: [{ name: 'y', value: '2' }] });
    expect(urlOf(more, values()).text).toBe(`${ORIGIN}/a?x=1&y=2`);
  });
});

describe('a JSON body', () => {
  it('can’t be broken by a value', () => {
    const value = 'a"},{"b\\\n';
    expect(JSON.parse(resolveJson('{"name":"{{n}}"}', () => value).text)).toEqual({ name: value });
  });

  it('takes a bare name as a number', () => {
    expect(jsonProblem('{"amount": {{amount}}, "to": "{{to}}"}')).toBeNull();
    expect(resolveJson('{"amount": {{amount}}}', () => '100').text).toBe('{"amount": 100}');
  });

  it.each([
    ['{"a": 1,}', 1, 8, 'comma'],
    ['{\n  "a": 1\n  "b": 2\n}', 3, 3, 'Expected a comma or }'],
    ["{'a': 1}", 1, 2, 'double quotes'],
    ['{"a": \'x\'}', 1, 7, 'double quotes'],
    ['{"a": "x}', 1, 7, 'closing quote'],
    ['{"a": 1', 1, 8, 'closing }'],
    ['[1, 02]', 1, 5, 'value'],
    ['{"a" 1}', 1, 6, 'Expected :'],
    ['{} x', 1, 4, 'follow'],
    ['', 1, 1, 'missing'],
    ['{"a": "\\x"}', 1, 8, 'escape'],
  ])('says where %j goes wrong', (text, line, column, message) => {
    expect(jsonProblem(text)).toMatchObject({ line, column, message: expect.stringContaining(message) });
  });

  it('agrees with JSON.parse on what is JSON', () => {
    const texts = ['{}', '[]', '[[],{}]', 'null', '-1.5e+3', '"\\u00e9"', '{"a":[true,false]}', '01', '1.'];
    texts.push('+1', '.5', 'nul', '[1 2]', '{"a"}', '"\t"', '{"a":1}}', '"\u007f"', '[,1]', '{,}', '-');
    for (const text of texts) {
      let fine = true;
      try {
        JSON.parse(text);
      } catch {
        fine = false;
      }
      expect(jsonProblem(text) === null, text).toBe(fine);
    }
  });

  it('is tidied only when nothing is lost', () => {
    expect(tidyJson('{"a":"{{b}}"}')).toBe('{\n  "a": "{{b}}"\n}');
    expect(tidyJson('{"a":{{b}}}')).toBeNull();
  });
});
