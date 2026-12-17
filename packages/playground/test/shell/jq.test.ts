import { describe, expect, it } from 'vitest';
import { jq } from '../../src/shell/jq.ts';

const DOC = JSON.stringify({
  id: 'q1',
  fee: { total: '1.00' },
  assets: [{ asset: 'a' }, { asset: 'b' }],
  none: null,
});

describe('jq', () => {
  it.each([
    [['.id'], '"q1"'],
    [['-r', '.id'], 'q1'],
    [['.fee.total', '-r'], '1.00'],
    [['.assets[1].asset'], '"b"'],
    [['-r', '.assets[].asset'], 'a\nb'],
    [['.missing'], 'null'],
    [['.none.deeper'], 'null'],
    [['.assets[9]'], 'null'],
  ])('%j gives %s', (args, out) => expect(jq(args, DOC)).toBe(out));

  it('tidies a whole document', () => expect(jq([], '{"a":1}')).toBe('{\n  "a": 1\n}'));

  it('follows a list at the top', () => expect(jq(['.[0].a'], '[{"a":1}]')).toBe('1'));

  it.each([
    [['.a | length'], '{}', 'only follows paths'],
    [['.a'], '<html>', 'isn’t JSON'],
    [['.a'], '', 'nothing to read'],
    [['.id.x'], DOC, 'in a string'],
    [['.a'], '[]', 'in a list'],
  ])('%j over %s says why not', (args, input, why) => expect(() => jq(args, input)).toThrow(why));
});
