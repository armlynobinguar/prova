import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { ConfigError, coreScenarios, loadConfig, transferScenarios } from '@prova/anchor';
import { keysFile, newKeys } from '@prova/anchor/keys';
import { serveAnchor } from '@prova/anchor/serve';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { Jobs } from '../dashboard/jobs.ts';
import { startDashboard } from '../dashboard/server.ts';
import { demoApp } from '../demo/app.ts';
import { ANCHOR_URL } from '../harness.ts';
import { toHtml } from '../report/html.ts';
import { toJson } from '../report/json.ts';
import { toJunit } from '../report/junit.ts';
import { toMarkdown } from '../report/markdown.ts';
import { COLOURS, PLAIN, refusals, resultLine, totals } from '../report/text.ts';
import { originOf } from '../runs/origin.ts';
import { DEFAULT_RUNS_DIR, RunStore } from '../runs/store.ts';
import type { StoredRun } from '../runs/types.ts';
import { PROVA_DIR } from '../setup/files.ts';
import { readSetup, type Setup } from '../setup/load.ts';
import { reportKey, type ReportKey } from '../sign/keys.ts';
import { verifySigned } from '../sign/signature.ts';
import { ScenarioStore } from '../setup/scenario-store.ts';
import { SettingsStore } from '../setup/settings-store.ts';
import { runApp } from '../suite.ts';
import type { RunReport } from '../types.ts';
import { parseArgs, USAGE, UsageError, type Command } from './args.ts';
import { loadApp } from './load.ts';
import { probe } from './probe.ts';
import { APP_TEMPLATE } from './template.ts';

export { endQuietlyWhenUnread } from './pipe.ts';

export interface CliIo {
  out: (text: string) => void;
  err: (text: string) => void;
  cwd: string;
  /** Whether to print colours. */
  colour: boolean;
  /** Resolves when the dashboard or the anchor should stop. Without it, they run until the process does. */
  stop?: Promise<void>;
  env?: Record<string, string | undefined>;
  /** How to call this command again, for the hints it prints: `npx useprova` unless told otherwise. */
  command?: string;
  /** Where the built pages are, when they aren't where the repository keeps them. */
  pages?: { dashboard: string; playground: string };
  version?: string;
  /** Reaches real anchors for `prova probe`. Defaults to the global fetch; tests pass one to an anchor in the process. */
  fetch?: typeof fetch;
}

const commandOf = (io: CliIo) => io.command ?? 'npx useprova';

/** Your settings and scenarios, or a usage error naming the file that's broken. */
async function setup(io: CliIo): Promise<Setup> {
  const found = await readSetup(io.cwd).catch((e: unknown) => {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  });
  for (const b of found.broken)
    io.err(`prova: left out .prova/scenarios/${b.file}: ${b.problems.join('; ')}\n`);
  return found;
}

/** What someone would want to do after this run, for a person at a terminal. */
function nextSteps(c: Extract<Command, { kind: 'run' }>, report: RunReport, command: string): string[] {
  const where = c.runs === null || c.runs === DEFAULT_RUNS_DIR ? '' : ` --runs ${c.runs}`;
  return [
    ...(report.refused > 0 && c.runs !== null
      ? [`See the calls behind each refusal: ${command} dashboard ${c.demo ? '--demo' : c.app}${where}`]
      : []),
    ...(c.demo ? [`Now your own app: ${command} init my-app.ts`] : []),
  ];
}

async function run(c: Extract<Command, { kind: 'run' }>, io: CliIo): Promise<number> {
  const app = c.demo ? demoApp() : await loadApp(c.app!, io.cwd);
  const { settings, scenarios } = await setup(io);
  const paint = io.colour ? COLOURS : PLAIN;
  if (!c.quiet) {
    io.out(`Running ${app.name} against Prova’s scenarios\n`);
    const changed = Object.entries(settings).map(([k, v]) => `${k}=${v}`);
    if (changed.length) io.out(`With your settings: ${changed.join(' ')}\n`);
    io.out('\n');
  }
  const report = await runApp(app, {
    env: settings,
    scenarios,
    timeoutMs: c.timeoutMs,
    ...(c.only.length ? { only: c.only } : {}),
    ...(c.transfers ? { transfers: true } : {}),
    ...(c.quiet ? {} : { onResult: (r) => io.out(`${resultLine(r, paint)}\n`) }),
  }).catch((e: unknown) => {
    // An unknown --only id is the user's typo, not a crash.
    if (e instanceof Error && /^No scenario called/.test(e.message)) throw new UsageError(e.message);
    throw e;
  });
  if (!c.quiet && report.refused > 0) io.out(`\n${refusals(report, paint)}\n`);
  io.out(`\n${totals(report, paint)}\n`);
  const signing = c.sign && (c.json !== null || c.runs !== null) ? await signingKey(io) : null;
  const key = signing?.key;
  // Kept first: the HTML names the signed file to check, the JSON report or else the kept run.
  let kept: { run: StoredRun; path: string } | null = null;
  if (c.runs !== null) {
    const dir = resolve(io.cwd, c.runs);
    try {
      const run = await new RunStore(dir).save(
        report,
        { ...originOf(io.cwd), ...(Object.keys(settings).length ? { settings } : {}) },
        key,
      );
      kept = { run, path: join(c.runs, `${run.id}.json`) };
      if (!c.quiet) io.out(`Kept as run ${run.number} in ${dir}\n`);
    } catch (e) {
      // A read-only folder shouldn't turn a verdict into a crash.
      io.err(`prova: couldn’t keep the run in ${dir}: ${e instanceof Error ? e.message : String(e)}\n`);
    }
  }
  const json = c.json ? toJson(report, { evidence: c.evidence, ...(key ? { key } : {}) }) : null;
  const signed =
    key && c.json && json ? { signature: (JSON.parse(json) as StoredRun).signature, file: c.json } : null;
  const source = signed ?? (kept?.run.signature ? { signature: kept.run.signature, file: kept.path } : null);
  const seal = source?.signature
    ? { signer: source.signature.signer, digest: source.signature.digest, file: source.file }
    : undefined;
  for (const [file, text] of [
    [c.html, () => toHtml(report, seal ? { seal } : {})],
    [c.json, () => json!],
    [c.junit, () => toJunit(report)],
    [c.markdown, () => toMarkdown(report, seal ? { seal: { ...seal, file: basename(seal.file) } } : {})],
  ] as const) {
    if (!file) continue;
    const path = resolve(io.cwd, file);
    writeFileSync(path, text());
    io.out(`Wrote ${path}\n`);
  }
  if (signing && !c.quiet) {
    const where = signing.from === 'env' ? 'PROVA_REPORT_SECRET' : signing.file;
    io.out(
      `${signing.from === 'created' ? 'Made a report key and signed' : 'Signed'} as ${signing.key.publicKey()} (${where})\n`,
    );
  }
  if (!c.quiet) for (const hint of nextSteps(c, report, commandOf(io))) io.out(`${paint.dim(hint)}\n`);
  return report.refused > 0 ? 1 : 0;
}

/** Checks a signed report or kept run, and says what it found. */
function verify(c: Extract<Command, { kind: 'verify' }>, io: CliIo): number {
  const path = resolve(io.cwd, c.file);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    const missing = (e as NodeJS.ErrnoException).code === 'ENOENT';
    throw new UsageError(missing ? `No file at ${path}` : `${path} isn’t JSON`);
  }
  const v = verifySigned(value, c.signer ? { signer: c.signer } : {});
  if (!v.ok) {
    io.err(`✗ ${v.message}\n`);
    return 1;
  }
  const report = (value as { report?: RunReport }).report ?? (value as RunReport);
  io.out(`✓ Signed by ${v.signer} at ${v.signedAt}, and unchanged since\n`);
  if (typeof report.app === 'string')
    io.out(`  ${report.app}: ${report.struck} struck, ${report.refused} refused\n`);
  io.out(`  sha256 ${v.digest}\n`);
  if (!c.signer) io.out('  Pass --signer <G...> to also require that account’s signature.\n');
  return 0;
}

/** The key to sign with, or a usage error that says what's wrong with the one given. */
async function signingKey(io: CliIo): Promise<ReportKey> {
  return reportKey(io.cwd).catch((e: unknown) => {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  });
}

const portTaken =
  (port: number) =>
  (e: unknown): never => {
    if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE')
      throw new UsageError(`Port ${port} is taken: pass another with --port`);
    throw e;
  };

async function anchor(c: Extract<Command, { kind: 'anchor' }>, io: CliIo): Promise<number> {
  const file = resolve(io.cwd, '.env');
  const env: Record<string, string | undefined> = {
    ...(existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}),
    ...(io.env ?? process.env),
    ...(c.port === null ? {} : { PORT: String(c.port) }),
  };
  // Enough for trying things out: your own keep tokens working over a restart.
  const made = !env.PROVA_SIGNING_SECRET && !env.PROVA_JWT_SECRET;
  const config = loadConfig(made ? { ...env, ...newKeys().env } : env);
  const running = await serveAnchor({
    config,
    log: (line) => io.out(`${line}\n`),
    warn: (line) => io.err(`${line}\n`),
    ...(io.pages && { playgroundDir: io.pages.playground }),
  }).catch(portTaken(config.port));
  if (made) io.out(`Using a throwaway signing key. To keep one: ${commandOf(io)} keys >> .env\n`);
  io.out(`Playground: http://localhost:${running.port}/playground\n`);
  await (io.stop ?? new Promise<never>(() => {}));
  await running.close();
  return 0;
}

async function dashboard(c: Extract<Command, { kind: 'dashboard' }>, io: CliIo): Promise<number> {
  const store = new RunStore(resolve(io.cwd, c.runs));
  const file = c.app;
  const load = c.demo ? async () => demoApp() : file !== null ? () => loadApp(file, io.cwd) : null;
  // Loaded once up front, so a wrong file name is said here and not on the first run.
  const app = load && {
    name: (await load()).name,
    command: `${commandOf(io)} run ${c.demo ? '--demo' : file}`,
  };
  const prova = resolve(io.cwd, PROVA_DIR);
  const jobs =
    load &&
    new Jobs({
      store,
      load,
      cwd: io.cwd,
      timeoutMs: c.timeoutMs,
      setup: () => readSetup(io.cwd),
      key: async () => (await reportKey(io.cwd)).key,
    });
  const setup = { settings: new SettingsStore(prova), scenarios: new ScenarioStore(prova) };
  // Signs like your local anchor when PROVA_SIGNING_SECRET is set, so a receiver set up for it passes as is.
  const given = process.env.PROVA_SIGNING_SECRET ?? '';
  const callbackSecret = StrKey.isValidEd25519SecretSeed(given) ? given : Keypair.random().secret();
  const page = io.pages && { pageDir: io.pages.dashboard };
  const running = await startDashboard({
    store,
    jobs,
    app,
    port: c.port,
    setup,
    callbackSecret,
    ...page,
  }).catch(portTaken(c.port));
  io.out(`Prova dashboard on ${running.url}\nRuns from ${store.dir}\n`);
  if (!app) io.out(`To run your app from it, start it with the app: ${commandOf(io)} dashboard my-app.ts\n`);
  await (io.stop ?? new Promise<never>(() => {}));
  await running.close();
  return 0;
}

async function list(io: CliIo, transfers: boolean): Promise<number> {
  const config = loadConfig({
    PROVA_PUBLIC_URL: ANCHOR_URL,
    ...newKeys().env,
  });
  const core = [...coreScenarios(config), ...(transfers ? transferScenarios(config) : [])];
  const { scenarios } = await setup(io);
  for (const s of [...core, ...scenarios])
    io.out(`${s.code.padEnd(4)} ${s.id.padEnd(26)} ${s.does}; a good app ${s.expect}\n`);
  return 0;
}

function init(file: string, io: CliIo): number {
  const path = resolve(io.cwd, file);
  if (existsSync(path)) throw new UsageError(`${path} already exists: pick another name`);
  writeFileSync(path, APP_TEMPLATE);
  io.out(
    [
      `Wrote ${path}`,
      `It finds the anchor already: see what is struck with ${commandOf(io)} run ${file}`,
      'Then fill in run(), step by step: https://useprova.dev/docs/start',
      '',
    ].join('\n'),
  );
  return 0;
}

/** Runs one command and returns the exit code: 0 all struck, 1 something refused, 2 usage or crash. */
export async function main(args: string[], io: CliIo): Promise<number> {
  try {
    const command = parseArgs(args);
    switch (command.kind) {
      case 'help':
        io.out(USAGE);
        return 0;
      case 'dashboard':
        return await dashboard(command, io);
      case 'version':
        io.out(`${io.version ?? 'from a checkout'}\n`);
        return 0;
      case 'keys':
        io.out(keysFile());
        return 0;
      case 'anchor':
        return await anchor(command, io);
      case 'list':
        return await list(io, command.transfers);
      case 'verify':
        return verify(command, io);
      case 'probe':
        return await probe(command, io);
      case 'init':
        return init(command.file, io);
      case 'run':
        return await run(command, io);
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    io.err(
      e instanceof UsageError || e instanceof ConfigError
        ? `prova: ${message}\n`
        : `prova: ${e instanceof Error ? (e.stack ?? message) : message}\n`,
    );
    return 2;
  }
}
