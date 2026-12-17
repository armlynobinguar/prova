import type { Bench } from '../bench/bench.ts';
import type { Problem } from '../bench/build.ts';
import { draftOf, fillerOf, REQUESTS, requestById, VARIABLES, type Draft } from '../bench/collection.ts';
import type { Entry } from '../bench/history.ts';
import { jsonProblem } from '../bench/json.ts';
import type { Scenarios } from '../bench/scenarios.ts';
import type { StepResult } from '../flow/result.ts';
import { readCurl } from './curl.ts';
import { jq } from './jq.ts';
import { parse, type Step, type Word } from './words.ts';

export type Tone = 'ok' | 'warn' | 'bad' | 'dim' | '';

/** The guided run, as the terminal plays it. */
export interface Guided {
  /** The title of the step to run next, or null when all are done. */
  next(): string | null;
  /** Runs it. Null when it can't run now, e.g. for a mistake in the form. */
  run(): Promise<StepResult | null>;
  restart(): void;
}

export interface ShellHost {
  bench: Bench;
  scenarios: Scenarios;
  guided: Guided;
  /** Where copied code points instead of this page. */
  codeOrigin: string;
  /** Opens a request in its own tab. */
  open(requestId: string): void;
  print(text: string, tone?: Tone): void;
  clear(): void;
}

interface Command {
  use: string;
  about: string;
  /** What Tab offers after it. */
  options?: () => string[];
  /** Returns what it writes for the next command, or for the screen. */
  run(args: string[], input: string): Promise<string> | string;
}

class Stopped extends Error {}

const table = (rows: string[][]) => {
  const widths = rows[0]?.map((_, i) => Math.max(...rows.map((r) => r[i]!.length))) ?? [];
  return rows
    .map((r) =>
      r
        .map((cell, i) => cell.padEnd(widths[i]!))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
};

const pretty = (text: string) => {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
};

/**
 * A small shell over the workbench: the same requests, variables, scenarios
 * and checks, by name. It reads enough of a real one to take a pasted curl.
 * It has no files and reaches nothing but this page's anchor.
 */
export class Shell {
  private last: Entry | null = null;
  private stopping: (() => void) | null = null;
  private stopped = false;

  constructor(private readonly host: ShellHost) {}

  get busy(): boolean {
    return this.stopping !== null;
  }

  /** Stops after the request on its way, and doesn't wait for a sleep. */
  stop(): void {
    this.stopped = true;
    this.stopping?.();
  }

  /** Runs what was typed. Throws Unfinished, with nothing run, when there is more to come. */
  run(source: string): Promise<boolean> {
    const steps = parse(source);
    const halt = new Promise<never>((_, no) => (this.stopping = () => no(new Stopped())));
    halt.catch(() => {});
    this.halt = halt;
    this.stopped = false;
    return this.play(steps)
      .catch((e: unknown) => {
        this.host.print(e instanceof Stopped ? 'Stopped' : String(e), 'bad');
        return false;
      })
      .finally(() => (this.stopping = null));
  }
  private halt: Promise<never> = new Promise(() => {});

  /** What could follow the text: the whole words, for the last one typed. */
  complete(text: string): { word: string; options: string[] } {
    const word = /[^\s|;&$={}]*$/.exec(text)![0];
    const before = text.slice(0, text.length - word.length);
    const command = /(?:^|[|;&(]\s*)(\w+)\s[^|;&]*$/.exec(before)?.[1];
    const all = /(\$|\{\{)$/.test(before)
      ? this.host.bench.vars.list().map((v) => v.name)
      : command
        ? (this.commands[command]?.options?.() ?? [])
        : Object.keys(this.commands);
    return { word, options: all.filter((o) => o.startsWith(word) && o !== word) };
  }

  private async play(steps: readonly Step[], capture?: string[]): Promise<boolean> {
    let ok = true;
    for (const step of steps) {
      if (step.and && !ok) continue;
      if (this.stopped) throw new Stopped();
      ok = true;
      let text = '';
      for (const words of step.commands) {
        try {
          text = await this.one(words, text);
        } catch (e) {
          if (e instanceof Stopped) throw e;
          ok = false;
          this.host.print(e instanceof Error ? e.message : String(e), 'bad');
          text = '';
          break;
        }
      }
      if (text !== '') {
        if (capture) capture.push(text);
        else this.host.print(text);
      }
    }
    return ok;
  }

  private async one(words: readonly Word[], input: string): Promise<string> {
    const [first] = words[0]!;
    const set = words.length === 1 && typeof first === 'string' && /^([A-Za-z_]\w*)=/.exec(first);
    const args = [];
    for (const w of words) args.push(await this.expand(w));
    if (set) return this.set(set[1]!, args[0]!.slice(set[0].length));
    const [name = '', ...rest] = args;
    const command = Object.hasOwn(this.commands, name) ? this.commands[name] : undefined;
    if (!command) throw new Error(`There is no “${name}” here. Type help to see what there is`);
    return command.run(rest, input);
  }

  private async expand(word: Word): Promise<string> {
    let text = '';
    for (const part of word) {
      if (typeof part === 'string') text += part;
      else if ('run' in part) {
        const out: string[] = [];
        if (!(await this.play(parse(part.run), out))) throw new Error('So the rest of the line didn’t run');
        text += out.join('\n').trimEnd();
      } else text += this.value(part.name);
    }
    return text;
  }

  /** $TOKEN and $token are both the variable `token`. */
  private known = (name: string) => {
    const { vars } = this.host.bench;
    return vars.get(name) || !vars.get(name.toLowerCase()) ? name : name.toLowerCase();
  };

  private value(written: string): string {
    const name = this.known(written);
    const value = this.host.bench.valueOf(name);
    if (value !== '') return value;
    throw new Error(
      `$${written} is empty. ${fillerOf(name) ? `Fill it with: fill ${name}` : `Set it with: ${written}=…`}`,
    );
  }

  private set(written: string, value: string): string {
    this.host.bench.setVariable(this.known(written), value);
    return '';
  }

  private template(id: string | undefined) {
    const found = requestById(id ?? null);
    if (found) return found;
    throw new Error(
      id ? `There is no request “${id}”. Type ls to see them` : 'Which one? Type ls to see them',
    );
  }

  private latest(): Entry {
    const entry = this.last ?? this.host.bench.history.entries[0];
    if (!entry) throw new Error('Nothing was sent yet. Try: send toml');
    return entry;
  }

  private async deliver(draft: Draft, id: string | null, title: string, hint: string): Promise<Entry> {
    const { bench, scenarios, print } = this.host;
    const sent = await bench.send(draft, id, title);
    if ('kind' in sent) throw new Error(this.why(sent, hint));
    this.last = sent;
    if (scenarios.running) await scenarios.refresh();
    if (sent.error !== null) throw new Error(`No answer: ${sent.error}`);
    print(
      `${sent.method} ${new URL(sent.url).pathname}  ${sent.status}  ${sent.ms} ms`,
      sent.status < 400 ? 'ok' : 'bad',
    );
    for (const c of sent.checks ?? []) if (c.ok === false) print(`✕ ${c.text}  ${c.ref}`, 'warn');
    return sent;
  }

  private why(p: Problem, hint: string): string {
    if (p.kind === 'missing') {
      const names = p.names.map((n) => `{{${n}}}`).join(', ');
      const filled = this.host.bench.fillersFor(p.names).length > 0;
      return `Not sent: ${names} ${p.names.length > 1 ? 'are' : 'is'} empty. ${filled ? `Try: ${hint || `fill ${p.names.join(' ')}`}` : `Set it with: ${p.names[0]}=…`}`;
    }
    if (p.kind === 'json')
      return `Not sent: the body isn’t JSON. Line ${p.line}, column ${p.column}: ${p.message}`;
    if (p.kind === 'header') return `Not sent: ${p.name} can’t go out as a header`;
    if (p.kind === 'url') return `Not sent: “${p.url}” isn’t a web address`;
    return `Not sent: this terminal only reaches its own anchor, ${this.host.bench.origin}, not ${p.origin}`;
  }

  private async fill(names: readonly string[]): Promise<void> {
    const { bench } = this.host;
    for (const t of bench.fillersFor(names)) {
      if (this.stopped) throw new Stopped();
      const draft = draftOf(bench.history.draft(t.id) ?? t);
      await this.deliver(draft, t.id, t.title, '');
      const empty = t.fills.find((f) => bench.valueOf(f) === '');
      if (empty)
        throw new Error(bench.vars.get(empty)?.why ?? `“${t.title}” didn’t give {{${empty}}}. See: last`);
    }
  }

  private requests = () => REQUESTS.map((r) => r.id);
  private variables = () => VARIABLES.map((v) => v.name);

  private readonly commands: Record<string, Command> = {
    help: {
      use: 'help',
      about: 'this list',
      run: () =>
        `${table(Object.values(this.commands).map((c) => [c.use, c.about]))}\n\nNAME=value sets a variable, $NAME or {{name}} uses it, and NAME=$(…) keeps an answer.\nJoin commands with |, && and ;. Tab completes, ↑ brings back, Ctrl+C stops.`,
    },
    run: {
      use: 'run',
      about: 'play the whole transfer, or the rest of it',
      run: async () => {
        const { guided, print } = this.host;
        if (guided.next() === null) guided.restart();
        for (let title = guided.next(); title !== null; title = guided.next()) {
          if (this.stopped) throw new Stopped();
          const result = await guided.run();
          if (!result) throw new Error('The transfer’s form has a mistake. See Guided run');
          if (!result.ok)
            throw new Error(`✕ ${title}: ${result.error}${result.hint ? `. ${result.hint}` : ''}`);
          print(`✓ ${title}: ${result.summary}`, 'ok');
        }
        return '';
      },
    },
    ls: {
      use: 'ls',
      about: 'the requests you can send',
      run: () => table(REQUESTS.map((r) => [r.id, r.sep, r.method, r.title])),
    },
    send: {
      use: 'send <request> [field=value] [--fill]',
      about: 'send one, changed or not; --fill gets what it needs first',
      options: () => [...this.requests(), '--fill'],
      run: async (args) => {
        const t = this.template(args.find((a) => a !== '--fill' && !a.includes('=')));
        const draft = draftOf(this.host.bench.history.draft(t.id) ?? t);
        for (const a of args) if (a.includes('=')) change(draft, a);
        if (args.includes('--fill')) {
          const built = this.host.bench.build(draft);
          if (!built.ok && built.problem.kind === 'missing') await this.fill(built.problem.names);
        }
        const line = ['send', ...args, '--fill'].join(' ');
        const sent = await this.deliver(draft, t.id, t.title, line);
        return pretty(sent.answer);
      },
    },
    curl: {
      use: 'curl [-X -H -d --json -i] <address>',
      about: 'send your own; /sep38/info is enough of an address',
      run: async (args) => {
        const { bench, codeOrigin } = this.host;
        const { draft, include } = readCurl(args, bench.origin, codeOrigin);
        const { id, title } = bench.identify(draft);
        const sent = await this.deliver(draft, id, title, '');
        const head = include
          ? `HTTP ${sent.status}\n${sent.answerHeaders.map((h) => h.join(': ')).join('\n')}\n\n`
          : '';
        return head + sent.answer;
      },
    },
    fill: {
      use: 'fill <variable>',
      about: 'send whatever gets a variable, e.g. fill token',
      options: this.variables,
      run: async (args) => {
        const names = args.map(this.known);
        const odd = names.find((n) => !fillerOf(n));
        if (odd !== undefined || names.length === 0)
          throw new Error(
            odd ? `No request fills “${odd}”. Type vars to see them` : 'Fill what? Type vars to see them',
          );
        await this.fill(names);
        return '';
      },
    },
    vars: {
      use: 'vars',
      about: 'the variables, and what is in them',
      run: () =>
        table(
          this.host.bench.vars
            .list()
            .map((v) => [
              v.name,
              v.value === ''
                ? '—'
                : v.secret
                  ? `${v.value.slice(0, 8)}… (echo $${v.name} for all of it)`
                  : v.value,
            ]),
        ),
    },
    scenario: {
      use: 'scenario [name | stop]',
      about: 'make the anchor fail one of its ways, or put it right',
      options: () => [...this.host.scenarios.state.list.map((s) => s.id), 'stop'],
      run: async ([id]) => {
        const { scenarios } = this.host;
        if (scenarios.state.list.length === 0) await scenarios.refresh();
        const { list } = scenarios.state;
        if (id === undefined)
          return table(list.map((s) => [s.id === scenarios.running?.id ? '*' : ' ', s.id, s.name]));
        // The end of a name will do, e.g. rejected for sep12.rejected.
        const found = list.find((s) => s.id === id || s.id.endsWith(`.${id}`));
        if (!found && id !== 'stop')
          throw new Error(`There is no scenario “${id}”. Type scenario to see them`);
        await scenarios.choose(found?.id ?? null);
        if (scenarios.state.problem) throw new Error(scenarios.state.problem);
        return found
          ? `${found.name}: Prova ${found.does}.\nA good app ${found.expect}.`
          : 'The anchor works as it should';
      },
    },
    checks: {
      use: 'checks',
      about: 'what the SEPs say of the last request',
      run: () => {
        const { checks, title, scenario } = this.latest();
        const marks = { true: '✓', false: '✕', null: '•' };
        const lines = checks?.map((c) => `${marks[`${c.ok}`]} ${c.text}  ${c.ref}`) ?? [
          'No SEP has rules for it',
        ];
        if (scenario) lines.push(`With ${scenario.name} on, a good app ${scenario.expect}.`);
        return [`${title}:`, ...lines].join('\n');
      },
    },
    last: {
      use: 'last',
      about: 'the last answer again, e.g. last | jq .id',
      run: () => pretty(this.latest().answer),
    },
    jq: { use: 'jq [-r] <path>', about: 'pick from an answer, e.g. | jq -r .id', run: jq },
    grep: {
      use: 'grep <text>',
      about: 'keep the lines with it',
      run: ([text = ''], input) => {
        const found = input.split('\n').filter((l) => l.toLowerCase().includes(text.toLowerCase()));
        if (found.length === 0) throw new Error(`No line has “${text}”`);
        return found.join('\n');
      },
    },
    open: {
      use: 'open <request>',
      about: 'open one in its own tab, to edit there',
      options: this.requests,
      run: ([id]) => {
        this.host.open(this.template(id).id);
        return '';
      },
    },
    echo: { use: 'echo <text>', about: 'write it out', run: (args) => args.join(' ') },
    sleep: {
      use: 'sleep <seconds>',
      about: 'wait, at most 60',
      run: async ([s]) => {
        const seconds = Number(s);
        if (!(seconds >= 0 && seconds <= 60)) throw new Error('Wait how long? From 0 to 60 seconds');
        await Promise.race([new Promise((done) => setTimeout(done, seconds * 1000)), this.halt]);
        return '';
      },
    },
    clear: {
      use: 'clear',
      about: 'empty the screen',
      run: () => {
        this.host.clear();
        return '';
      },
    },
  };
}

/** Puts name=value into a request: in the address if it has such a param, else in the body. name= takes it out. */
function change(d: Draft, pair: string): void {
  const at = pair.indexOf('=');
  const [name, value] = [pair.slice(0, at), pair.slice(at + 1)];
  if (d.body === '' || d.params.some((p) => p.name === name)) {
    d.params = d.params.filter((p) => p.name !== name);
    if (value !== '') d.params.push({ name, value });
    return;
  }
  if (jsonProblem(d.body))
    throw new Error('Its body isn’t JSON since you edited it, so a field can’t be changed from here');
  const body = JSON.parse(d.body) as Record<string, unknown>;
  if (value === '') delete body[name];
  else body[name] = value;
  d.body = JSON.stringify(body, null, 2);
}
