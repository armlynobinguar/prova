import { describe, expect, it } from 'vitest';
import { fillerOf, REQUESTS, VARIABLES, wordsOf } from '../../src/bench/collection.ts';
import { namesIn, resolve, Variables } from '../../src/bench/variables.ts';

describe('names and values', () => {
  it('finds each name once, in order', () => {
    expect(namesIn('{{b}}/x?{{ a }}={{b}}&{{not ok}}{{}}')).toEqual(['b', 'a']);
  });

  it('puts values in and leaves what is missing in place', () => {
    const values: Record<string, string> = { host: 'https://a.test', none: '' };
    expect(resolve('{{host}}/{{none}}/{{new}}', (n) => values[n] ?? '')).toEqual({
      text: 'https://a.test/{{none}}/{{new}}',
      missing: ['none', 'new'],
    });
  });

  it('puts a value in as it is, even one that looks like a name or a pattern', () => {
    expect(resolve('{{a}}', (n) => (n === 'a' ? '{{b}}$&$1' : 'never')).text).toBe('{{b}}$&$1');
  });
});

describe('Variables', () => {
  const vars = () =>
    new Variables([
      { name: 'token', about: 'A token', secret: true },
      { name: 'n', about: '', start: '1' },
    ]);

  it('remembers where a value came from', () => {
    const v = vars();
    expect(v.get('n')).toMatchObject({ value: '1', from: null });
    v.set('token', 'abc', 'login');
    expect(v.get('token')).toMatchObject({ value: 'abc', from: 'login', secret: true });
  });

  it('says why one is empty, until it is filled', () => {
    const v = vars();
    v.empty('token', 'The anchor did not sign the challenge');
    expect(v.get('token')).toMatchObject({ value: '', why: 'The anchor did not sign the challenge' });
    v.set('token', 'abc', 'you');
    expect(v.get('token')!.why).toBeNull();
  });

  it('starts again without what was added', () => {
    const v = vars();
    v.set('mine', 'x', 'you');
    v.set('n', '2', 'you');
    v.clear();
    expect(v.list().map((x) => [x.name, x.value])).toEqual([
      ['token', ''],
      ['n', '1'],
    ]);
  });
});

describe('the collection', () => {
  it('uses only variables it has, each filled by a request, by the page or by you', () => {
    const known = VARIABLES.map((v) => v.name);
    const used = new Set(REQUESTS.flatMap((r) => namesIn(wordsOf(r))));
    expect([...used].filter((n) => !known.includes(n))).toEqual([]);
    const given = ['anchor', 'account', 'callback_url'];
    expect(VARIABLES.filter((v) => !v.start && !given.includes(v.name) && !fillerOf(v.name))).toEqual([]);
  });

  it('fills a variable before anything needs it', () => {
    for (const [i, r] of REQUESTS.entries())
      for (const name of namesIn(wordsOf(r))) {
        const filler = fillerOf(name);
        if (filler) expect(REQUESTS.indexOf(filler), `${name} for ${r.id}`).toBeLessThan(i);
      }
  });
});
