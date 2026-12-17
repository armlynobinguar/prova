/** Part of a word: text as it is, $NAME, or $(a command). */
export type Part = string | { name: string } | { run: string };
export type Word = Part[];

export interface Step {
  /** After `&&`: only if the step before it worked. */
  and: boolean;
  /** Joined with `|`: each reads what the one before it wrote. */
  commands: Word[][];
}

/** The line isn't finished: a quote or a bracket is open, or it ends in `\`, `|` or `&&`. */
export class Unfinished extends Error {}

/** Where the `)` that closes a `$(` is, past any quotes and brackets in between. */
function closing(s: string, from: number): number {
  let depth = 1;
  let quote = '';
  for (let i = from; i < s.length; i++) {
    const c = s[i]!;
    if (c === '\\' && quote !== "'") i++;
    else if (quote) quote = c === quote ? '' : quote;
    else if (c === "'" || c === '"') quote = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  throw new Unfinished();
}

/**
 * Reads a line the way a shell does, as far as a pasted curl needs: quotes,
 * `\` at the end of a line, $NAME, $(…), `|`, `&&`, `;` and comments.
 */
export function parse(s: string): Step[] {
  const steps: Step[] = [];
  let word: Word | null = null;
  let command: Word[] = [];
  let commands = [command];
  let and = false;
  let quoted = false;

  const add = (part: Part) => {
    word ??= [];
    const last = word.length - 1;
    if (part === '' && last >= 0) return;
    if (typeof part === 'string' && typeof word[last] === 'string') word[last] += part;
    else word.push(part);
  };
  const endWord = () => {
    if (word) command.push(word);
    word = null;
  };
  const endCommand = (next: '|' | '&&' | ';') => {
    endWord();
    if (command.length === 0) {
      if (next === ';' && commands.length === 1 && !and) return;
      if (next === ';') throw new Unfinished();
      throw new Error(`There is no command before ${next}`);
    }
    command = [];
    if (next === '|') return void commands.push(command);
    steps.push({ and, commands });
    commands = [command];
    and = next === '&&';
  };

  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    const two = s.slice(i, i + 2);
    if (c === "'" && !quoted) {
      const end = s.indexOf("'", i + 1);
      if (end === -1) throw new Unfinished();
      add(s.slice(i + 1, end));
      i = end;
    } else if (c === '"') {
      quoted = !quoted;
      add('');
    } else if (c === '\\') {
      if (++i === s.length) throw new Unfinished();
      const next = s[i]!;
      if (next !== '\n') add(quoted && !'"\\$`'.includes(next) ? c + next : next);
    } else if (two === '$(') {
      const end = closing(s, i + 2);
      add({ run: s.slice(i + 2, end) });
      i = end;
    } else if (c === '$' && /^\$(\w+|\{\w+\})/.test(s.slice(i))) {
      const name = /^\$\{?(\w+)\}?/.exec(s.slice(i))!;
      add({ name: name[1]! });
      i += name[0].length - 1;
    } else if (quoted) add(c);
    else if (c === '\n' || c === ';') {
      // A line may end after | or &&, as in a shell.
      if (c === ';' || word || command.length > 0) endCommand(';');
    } else if (/\s/.test(c)) endWord();
    else if (c === '#' && !word) {
      while (i + 1 < s.length && s[i + 1] !== '\n') i++;
    } else if (two === '&&') {
      endCommand('&&');
      i++;
    } else if (c === '|') endCommand('|');
    else if (c === '>' || c === '<') throw new Error(`There are no files here, so ${c} does nothing`);
    else add(c);
  }
  if (quoted) throw new Unfinished();
  endCommand(';');
  return steps;
}
