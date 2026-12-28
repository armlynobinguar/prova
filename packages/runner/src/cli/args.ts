import { DEFAULT_RUNS_DIR } from '../runs/store.ts';

/** `prova run` and friends, parsed. */
export type Command =
  | {
      kind: 'run';
      app: string | null;
      demo: boolean;
      only: string[];
      json: string | null;
      html: string | null;
      junit: string | null;
      markdown: string | null;
      evidence: boolean;
      /** Where to keep the run for the dashboard, or null for --no-save. */
      runs: string | null;
      timeoutMs: number;
      quiet: boolean;
      /** Sign the JSON report and the kept run. Off with --no-sign. */
      sign: boolean;
      /** Also run the SEP-24 and SEP-6 transfer scenarios. */
      transfers: boolean;
    }
  | {
      kind: 'dashboard';
      /** Without an app or the demo, the dashboard shows runs but can't start one. */
      app: string | null;
      demo: boolean;
      runs: string;
      port: number;
      timeoutMs: number;
    }
  | {
      kind: 'probe';
      /** A home domain or URL of a real anchor's Testnet deployment. */
      target: string;
      only: string[];
      json: string | null;
      html: string | null;
      junit: string | null;
      markdown: string | null;
      evidence: boolean;
      runs: string | null;
      quiet: boolean;
      sign: boolean;
      /** Fund the throwaway account with Friendbot first. */
      fund: boolean;
      /** The longest real wait for a challenge or quote to expire. */
      waitMs: number;
      /** A public tunnel to the local callback receiver. */
      callbackUrl: string | null;
      callbackPort: number;
      callbackWaitMs: number;
      timeoutMs: number;
    }
  | { kind: 'verify'; file: string; signer: string | null }
  | { kind: 'list'; transfers: boolean }
  | { kind: 'init'; file: string }
  | { kind: 'anchor'; port: number | null }
  | { kind: 'keys' }
  | { kind: 'version' }
  | { kind: 'help' };

export class UsageError extends Error {}

export const USAGE = `prova: run your app against a mock Stellar anchor that says no on demand.

  prova run <app.ts>        Run your app against all 14 scenarios and print the verdicts
  prova run --demo          Run Prova's demo app, which is refused twice on purpose
  prova run --transfers     Also run the 14 SEP-24 and SEP-6 transfer scenarios
  prova dashboard [app.ts]  See your runs in the browser, and run the app from there
  prova list                List the scenarios and what each expects of your app
  prova probe <home-domain> Reverse mode: probe a real anchor's Testnet deployment against the SEPs
  prova verify <report.json> Check a signed report or kept run is exactly what was signed
  prova init [app.ts]       Write a starter app to fill in (default prova.app.ts)
  prova anchor              Start the mock anchor, with its playground, for your app to call
  prova keys                Print a signing key and a JWT secret, to give the anchor the same ones each time

Options for run (it also reads .prova/settings.json and .prova/scenarios):
  --only <id,id>            Only these scenarios, e.g. --only sep10.jwt-expires,sep31.refund
  --transfers               Also run the SEP-24 and SEP-6 transfer scenarios after the core 14
  --html <file>             Also write the report as one HTML page
  --json <file>             Also write the report as JSON
  --junit <file>            Also write it as JUnit XML, for CI tools that show test results
  --markdown <file>         Also write it as Markdown, for a pull request or a job summary
  --no-evidence             Leave the raw calls and steps out of the JSON
  --runs <dir>              Keep the run here for the dashboard (default .prova/runs)
  --no-save                 Don't keep it
  --no-sign                 Don't sign the JSON report or the kept run (signed with PROVA_REPORT_SECRET,
                            or a key kept in .prova/keys)
  --timeout <seconds>       Real time each scenario gets (default 15)
  --quiet                   Print only the totals

Options for list:
  --transfers               Also list the SEP-24 and SEP-6 transfer scenarios

Options for dashboard:
  --demo                    Run Prova's demo app from it
  --runs <dir>              The runs to show (default .prova/runs)
  --port <number>           Default 4310
  --timeout <seconds>       As for run

Options for probe (alias: prova reverse). Testnet only; https only, except localhost:
  --only <id,id>            Only these probes or groups, e.g. --only sep10,sep38.expired
  --wait <seconds>          Longest real wait for a challenge or quote to expire (default 30)
  --fund                    Fund the throwaway account with Friendbot first
  --callback-url <url>      A public tunnel to the local callback receiver, for a remote anchor
  --callback-port <number>  Port of the local callback receiver (default: any free one)
  --callback-wait <seconds> How long to wait for a callback (default 10)
  --timeout <seconds>       Real time each request gets (default 15)
  --html, --json, --junit, --markdown, --no-evidence, --runs, --no-save, --no-sign, --quiet  As for run

Options for verify:
  --signer <G...>           Also require this account's signature

Options for anchor:
  --port <number>           Default 8080

run exits 0 when every scenario is struck, 1 when any is refused, 2 on a usage error.
probe exits 0 when nothing is refused, 1 when anything is, 2 on a usage error or a toml off Testnet.
verify exits 0 when the report is as it was signed, 1 when it isn't, 2 on a usage error.
`;

const value = (args: string[], i: number, flag: string): string => {
  const v = args[i + 1];
  if (v === undefined || v.startsWith('--')) throw new UsageError(`${flag} needs a value`);
  return v;
};

/** Reads the value of --timeout, in ms. */
function timeout(args: string[], i: number): number {
  const seconds = Number(value(args, i, '--timeout'));
  if (!(seconds > 0)) throw new UsageError('--timeout must be a positive number of seconds');
  return seconds * 1000;
}

/** Reads the value of --port. */
function port(args: string[], i: number): number {
  const n = Number(value(args, i, '--port'));
  if (!Number.isInteger(n) || n < 0 || n > 65_535)
    throw new UsageError('--port must be a number from 0 to 65535');
  return n;
}

function parseAnchor(rest: string[]): Command {
  let chosen: number | null = null;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === '--port') chosen = port(rest, i++);
    else if (a === '--help' || a === '-h') return { kind: 'help' };
    else throw new UsageError(`Unknown option ${a}. Try prova --help`);
  }
  return { kind: 'anchor', port: chosen };
}

function parseVerify(rest: string[]): Command {
  let file: string | null = null;
  let signer: string | null = null;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === '--signer') {
      signer = value(rest, i++, a);
      if (!/^G[A-Z2-7]{55}$/.test(signer)) throw new UsageError('--signer must be a Stellar account (G...)');
    } else if (a === '--help' || a === '-h') return { kind: 'help' };
    else if (a.startsWith('-')) throw new UsageError(`Unknown option ${a}. Try prova --help`);
    else if (file !== null) throw new UsageError(`One report at a time: got ${file} and ${a}`);
    else file = a;
  }
  if (file === null) throw new UsageError('prova verify needs a report, e.g. prova verify prova.json');
  return { kind: 'verify', file, signer };
}

function parseDashboard(rest: string[]): Command {
  const c: Extract<Command, { kind: 'dashboard' }> = {
    kind: 'dashboard',
    app: null,
    demo: false,
    runs: DEFAULT_RUNS_DIR,
    port: 4310,
    timeoutMs: 15_000,
  };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === '--demo') c.demo = true;
    else if (a === '--runs') c.runs = value(rest, i++, a);
    else if (a === '--timeout') c.timeoutMs = timeout(rest, i++);
    else if (a === '--port') c.port = port(rest, i++);
    else if (a === '--help' || a === '-h') return { kind: 'help' };
    else if (a.startsWith('-')) throw new UsageError(`Unknown option ${a}. Try prova --help`);
    else if (c.app !== null) throw new UsageError(`One app per dashboard: got ${c.app} and ${a}`);
    else c.app = a;
  }
  if (c.demo && c.app !== null) throw new UsageError('Pass an app file or --demo, not both');
  return c;
}

/** Reads a whole number of seconds, in ms. */
function secondsOf(args: string[], i: number, flag: string, min = 0): number {
  const seconds = Number(value(args, i, flag));
  if (!Number.isFinite(seconds) || seconds < min)
    throw new UsageError(`${flag} must be a number of seconds${min > 0 ? ' above 0' : ''}`);
  return seconds * 1000;
}

const list = (raw: string) =>
  raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

function parseProbe(rest: string[]): Command {
  let target: string | null = null;
  const c: Omit<Extract<Command, { kind: 'probe' }>, 'target'> & { kind: 'probe' } = {
    kind: 'probe',
    only: [],
    json: null,
    html: null,
    junit: null,
    markdown: null,
    evidence: true,
    runs: DEFAULT_RUNS_DIR,
    quiet: false,
    sign: true,
    fund: false,
    waitMs: 30_000,
    callbackUrl: null,
    callbackPort: 0,
    callbackWaitMs: 10_000,
    timeoutMs: 15_000,
  };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === '--quiet' || a === '-q') c.quiet = true;
    else if (a === '--no-evidence') c.evidence = false;
    else if (a === '--no-save') c.runs = null;
    else if (a === '--no-sign') c.sign = false;
    else if (a === '--fund') c.fund = true;
    else if (a === '--runs') c.runs = value(rest, i++, a);
    else if (a === '--only') c.only.push(...list(value(rest, i++, a)));
    else if (a === '--json') c.json = value(rest, i++, a);
    else if (a === '--html') c.html = value(rest, i++, a);
    else if (a === '--junit') c.junit = value(rest, i++, a);
    else if (a === '--markdown') c.markdown = value(rest, i++, a);
    else if (a === '--wait') c.waitMs = secondsOf(rest, i++, a);
    else if (a === '--callback-wait') c.callbackWaitMs = secondsOf(rest, i++, a);
    else if (a === '--timeout') c.timeoutMs = secondsOf(rest, i++, a, 0.001);
    else if (a === '--callback-url') c.callbackUrl = value(rest, i++, a);
    else if (a === '--callback-port') c.callbackPort = port(rest, i++);
    else if (a === '--help' || a === '-h') return { kind: 'help' };
    else if (a.startsWith('-')) throw new UsageError(`Unknown option ${a}. Try prova --help`);
    else if (target !== null) throw new UsageError(`One anchor at a time: got ${target} and ${a}`);
    else target = a;
  }
  if (target === null)
    throw new UsageError('prova probe needs an anchor, e.g. prova probe testanchor.stellar.org');
  return { ...c, target };
}

/** Parses the arguments after `prova`. Throws UsageError with a message worth printing. */
export function parseArgs(args: string[]): Command {
  const [command, ...rest] = args;
  if (command === undefined || command === 'help' || command === '--help' || command === '-h')
    return { kind: 'help' };
  if (command === '--version' || command === '-v') return { kind: 'version' };
  if (command === 'list') {
    const unknown = rest.find((a) => a !== '--transfers');
    if (unknown !== undefined) throw new UsageError(`Unknown option ${unknown}. Try prova --help`);
    return { kind: 'list', transfers: rest.includes('--transfers') };
  }
  if (command === 'keys') return { kind: 'keys' };
  if (command === 'anchor') return parseAnchor(rest);
  if (command === 'init') {
    if (rest.length > 1) throw new UsageError('init takes one file name');
    return { kind: 'init', file: rest[0] ?? 'prova.app.ts' };
  }
  if (command === 'dashboard') return parseDashboard(rest);
  if (command === 'verify') return parseVerify(rest);
  if (command === 'probe' || command === 'reverse') return parseProbe(rest);
  if (command !== 'run') throw new UsageError(`Unknown command "${command}". Try prova --help`);

  const run: Extract<Command, { kind: 'run' }> = {
    kind: 'run',
    app: null,
    demo: false,
    only: [],
    json: null,
    html: null,
    junit: null,
    markdown: null,
    evidence: true,
    runs: DEFAULT_RUNS_DIR,
    timeoutMs: 15_000,
    quiet: false,
    sign: true,
    transfers: false,
  };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === '--demo') run.demo = true;
    else if (a === '--quiet' || a === '-q') run.quiet = true;
    else if (a === '--no-evidence') run.evidence = false;
    else if (a === '--no-save') run.runs = null;
    else if (a === '--no-sign') run.sign = false;
    else if (a === '--transfers') run.transfers = true;
    else if (a === '--runs') run.runs = value(rest, i++, a);
    else if (a === '--only')
      run.only.push(
        ...value(rest, i++, a)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      );
    else if (a === '--json') run.json = value(rest, i++, a);
    else if (a === '--html') run.html = value(rest, i++, a);
    else if (a === '--junit') run.junit = value(rest, i++, a);
    else if (a === '--markdown') run.markdown = value(rest, i++, a);
    else if (a === '--timeout') run.timeoutMs = timeout(rest, i++);
    else if (a === '--help' || a === '-h') return { kind: 'help' };
    else if (a.startsWith('-')) throw new UsageError(`Unknown option ${a}. Try prova --help`);
    else if (run.app !== null) throw new UsageError(`One app per run: got ${run.app} and ${a}`);
    else run.app = a;
  }
  if (run.demo && run.app !== null) throw new UsageError('Pass an app file or --demo, not both');
  if (!run.demo && run.app === null) throw new UsageError('prova run needs an app file, or --demo');
  return run;
}
