import { describe, expect, it } from 'vitest';
import { parse, Unfinished } from '../../src/shell/words.ts';

/** The words of a one-command line. */
const words = (line: string) => parse(line)[0]!.commands[0]!;

describe('a line of the terminal', () => {
  it('keeps quoted text whole, and only single quotes keep a $', () => {
    expect(words(`curl -d '{"a": "$b"}' "c d" e\\ f ''`)).toEqual([
      ['curl'],
      ['-d'],
      ['{"a": "$b"}'],
      ['c d'],
      ['e f'],
      [''],
    ]);
    expect(words('-H "Authorization: Bearer $TOKEN"')).toEqual([
      ['-H'],
      ['Authorization: Bearer ', { name: 'TOKEN' }],
    ]);
    expect(words('${a}b \\$c "\\n"')).toEqual([[{ name: 'a' }, 'b'], ['$c'], ['\\n']]);
  });

  it('reads a command over several lines, and one command after another', () => {
    expect(words("curl -X PUT \\\n  -H 'a: b'")).toEqual([['curl'], ['-X'], ['PUT'], ['-H'], ['a: b']]);
    const steps = parse('# first\nls && run; send quote |\n jq .id # why\n\n');
    expect(steps.map((s) => [s.and, s.commands.length])).toEqual([
      [false, 1],
      [true, 1],
      [false, 2],
    ]);
  });

  it('keeps a command inside $( ) as it is, brackets and quotes included', () => {
    expect(words(`TOKEN=$(curl "/a)" | jq '.b')`)).toEqual([['TOKEN=', { run: `curl "/a)" | jq '.b'` }]]);
  });

  it('leaves a lone & in an address alone', () => {
    expect(words('curl /price?a=1&b=2')).toEqual([['curl'], ['/price?a=1&b=2']]);
  });

  it.each(["echo 'a", 'echo "a', 'curl \\', 'ls |', 'ls &&', 'echo $(ls'])(
    'waits for the rest of %s',
    (line) => {
      expect(() => parse(line)).toThrow(Unfinished);
    },
  );

  it.each(['| jq', 'ls && && ls', 'ls > file'])('says what is wrong with %s', (line) => {
    expect(() => parse(line)).not.toThrow(Unfinished);
    expect(() => parse(line)).toThrow(/\w/);
  });

  it('finds nothing in an empty line', () => expect(parse('  \n # nothing\n')).toEqual([]));
});
