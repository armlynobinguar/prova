import { resolve, type Resolved } from './variables.ts';

export interface JsonProblem {
  message: string;
  line: number;
  column: number;
}

/**
 * Where a text stops being JSON, or null when it is JSON. Browsers word and
 * place this differently (Safari gives no place at all), so it has a reader of
 * its own. {{names}} count as values, in or out of quotes.
 */
export function jsonProblem(source: string): JsonProblem | null {
  // Digits of the same length keep every position where it was, and are fine inside a string too.
  const text = source.replace(/\{\{\s*[A-Za-z_]\w*\s*\}\}/g, (m) => '1'.repeat(m.length));
  let i = 0;
  const stop = (message: string, at = i): never => {
    const before = text.slice(0, at).split('\n');
    throw new Stop({ message, line: before.length, column: before.at(-1)!.length + 1 });
  };
  const space = () => {
    while (i < text.length && ' \t\r\n'.includes(text[i]!)) i++;
  };
  const string = () => {
    const start = i++;
    while (i < text.length) {
      const c = text[i]!;
      if (c === '"') return void i++;
      if (c === '\n') stop('This text has no closing quote', start);
      if (c < ' ') stop('Write tabs and the like as \\t');
      if (c === '\\') {
        if (!/^(["\\/bfnrt]|u[0-9a-fA-F]{4})/.test(text.slice(i + 1, i + 6))) stop('Not an escape JSON has');
        i++;
      }
      i++;
    }
    stop('This text has no closing quote', start);
  };
  const list = (close: string, item: () => void) => {
    i++;
    space();
    if (text[i] === close) return void i++;
    for (;;) {
      item();
      space();
      if (text[i] === close) return void i++;
      if (text[i] !== ',')
        stop(i >= text.length ? `The closing ${close} is missing` : `Expected a comma or ${close}`);
      const comma = i++;
      space();
      if (text[i] === close) stop('No comma after the last one', comma);
    }
  };
  const member = () => {
    space();
    if (text[i] !== '"') stop('Names go in "double quotes"');
    string();
    space();
    if (text[i] !== ':') stop('Expected : after the name');
    i++;
    value();
  };
  const value = (): void => {
    space();
    const c = text[i];
    if (c === undefined) stop('A value is missing');
    if (c === '{') return list('}', member);
    if (c === '[') return list(']', value);
    if (c === '"') return string();
    const word = /^(true|false|null|-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?)(?![\w.])/.exec(text.slice(i));
    if (!word) stop(c === "'" ? 'Text goes in "double quotes"' : 'Expected a value');
    i += word![0].length;
  };
  try {
    value();
    space();
    if (i < text.length) stop('Nothing can follow the end');
    return null;
  } catch (e) {
    if (e instanceof Stop) return e.problem;
    throw e;
  }
}

class Stop extends Error {
  constructor(readonly problem: JsonProblem) {
    super(problem.message);
  }
}

/** Puts values into a JSON text. They are escaped, so no value can break out of its string. */
export function resolveJson(text: string, valueOf: (name: string) => string): Resolved {
  return resolve(text, valueOf, (v) => JSON.stringify(v).slice(1, -1));
}

/** The same JSON, indented. Null when it isn't JSON as it stands. */
export function tidyJson(text: string): string | null {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return null;
  }
}
