import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { ConfigError, coreScenarios, loadConfig } from '@prova/anchor';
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
import { RunStore } from '../runs/store.ts';
import type { StoredRun } from '../runs/types.ts';
import { PROVA_DIR } from '../setup/files.ts';
import { readSetup, type Setup } from '../setup/load.ts';
import { reportKey, stampKey, type ReportKey } from '../sign/keys.ts';
import { StampError, stampSigned } from '../stamp/attach.ts';
import { HorizonError, horizonFromEnv } from '../stamp/horizon.ts';
import { checkStamp } from '../stamp/check.ts';
import { explorerUrl, type ReportStamp } from '../stamp/stamp.ts';
import { verifySigned } from '../sign/signature.ts';
import { ScenarioStore } from '../setup/scenario-store.ts';
import { SettingsStore } from '../setup/settings-store.ts';
import { runApp } from '../suite.ts';
import type { RunReport } from '../types.ts';
import { parseArgs, USAGE, UsageError, type Command } from './args.ts';
import { loadApp } from './load.ts';
import { APP_TEMPLATE } from './template.ts';

export interface CliIo {
  out: (text: string) => void;
  err: (text: string) => void;
  cwd: string;
  /** Whether to print colours. */
  colour: boolean;
  /** Resolves when the dashboard or the anchor should stop. Without it, they run until the process does. */
  stop?: Promise<void>;
  env?: Record<string, string | undefined>;
  /** Where the built pages are, when they aren't where the repository keeps them. */
  pages?: { dashboard: string; playground: string };
  version?: string;
}

/** Your settings and scenarios, or a usage error naming the file that's broken. */
async function setup(io: CliIo): Promise<Setup> {
  const found = await readSetup(io.cwd).catch((e: unknown) => {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  });
  for (const b of found.broken)
    io.err(`prova: left out .prova/scenarios/${b.file}: ${b.problems.join('; ')}\n`);
  return found;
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
  let json = c.json ? toJson(report, { evidence: c.evidence, ...(key ? { key } : {}) }) : null;
  const signed =
    key && c.json && json ? { signature: (JSON.parse(json) as StoredRun).signature, file: c.json } : null;
  const source = signed ?? (kept?.run.signature ? { signature: kept.run.signature, file: kept.path } : null);
  const seal = source?.signature
    ? { signer: source.signature.signer, digest: source.signature.digest, file: source.file }
    : undefined;
  // Stamped before anything is written, so every report can say where. The JSON report if there is one, else the run.
  if (c.stamp && seal) {
    try {
      const { key: from } = await stampKeyOrSay(io);
      if (signed && json) {
        const stamped = await stampSigned(JSON.parse(json) as object, from, horizonFromEnv());
        json = `${JSON.stringify(stamped, null, 2)}\n`;
        Object.assign(seal, { stamp: stamped.stamp });
      } else if (kept) {
        const { stamp: put } = await stampSigned(kept.run, from, horizonFromEnv());
        await new RunStore(resolve(io.cwd, c.runs!)).addStamp(kept.run.id, put);
        Object.assign(seal, { stamp: put });
      }
      const put = (seal as { stamp?: ReportStamp }).stamp;
      if (put && !c.quiet) io.out(`Stamped on testnet in ledger ${put.ledger}: ${put.explorer}\n`);
    } catch (e) {
      if (!(e instanceof StampError) && !(e instanceof HorizonError)) throw e;
      // The verdicts stand without the stamp: say so, and let `prova stamp` try again later.
      io.err(`prova: couldn’t stamp on testnet: ${e.message}. Try again with prova stamp.\n`);
    }
  }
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
  return report.refused > 0 ? 1 : 0;
}

/** Reads a report or kept run as JSON, or a usage error naming the file. */
function readReportFile(io: CliIo, file: string): { path: string; value: unknown } {
  const path = resolve(io.cwd, file);
  try {
    return { path, value: JSON.parse(readFileSync(path, 'utf8')) as unknown };
  } catch (e) {
    const missing = (e as NodeJS.ErrnoException).code === 'ENOENT';
    throw new UsageError(missing ? `No file at ${path}` : `${path} isn’t JSON`);
  }
}

/** Stamps a signed report on testnet, and writes the stamp into the file. */
async function stamp(c: Extract<Command, { kind: 'stamp' }>, io: CliIo): Promise<number> {
  const { path, value } = readReportFile(io, c.file);
  const { key } = await stampKeyOrSay(io);
  io.out(`Stamping on testnet from ${key.publicKey()}…\n`);
  try {
    const stamped = await stampSigned(value as object, key, horizonFromEnv());
    writeFileSync(path, `${JSON.stringify(stamped, null, 2)}\n`);
    io.out(`✓ Stamped in ledger ${stamped.stamp.ledger}: ${stamped.stamp.explorer}\n`);
    return 0;
  } catch (e) {
    if (!(e instanceof StampError) && !(e instanceof HorizonError)) throw e;
    io.err(`✗ ${e.message}\n`);
    return 1;
  }
}

async function stampKeyOrSay(io: CliIo): Promise<ReportKey> {
  return stampKey(io.cwd).catch((e: unknown) => {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  });
}

/** Checks a signed report or kept run, and its stamp on testnet, and says what it found. */
async function verify(c: Extract<Command, { kind: 'verify' }>, io: CliIo): Promise<number> {
  const { value } = readReportFile(io, c.file);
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
  const stamp = (value as { stamp?: unknown }).stamp;
  if (stamp === undefined) return 0;
  if (c.offline) {
    io.out('  It has a testnet stamp, not checked (--offline).\n');
    return 0;
  }
  const s = await checkStamp(stamp, v.digest, horizonFromEnv());
  if (!s.ok) {
    io.err(`✗ The stamp doesn’t hold: ${s.message}\n`);
    if (s.problem === 'unreachable') io.err('  Check the signature alone with --offline.\n');
    return 1;
  }
  io.out(`✓ Stamped on testnet at ${s.closedAt}, ledger ${s.ledger}, by ${s.account}\n`);
  io.out(`  ${explorerUrl(s.txHash)}\n`);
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
  if (made) io.out('Using a throwaway signing key. To keep one: prova keys >> .env\n');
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
  const app = load && { name: (await load()).name, command: `prova run ${c.demo ? '--demo' : file}` };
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
    stamp: async (run) => (await stampSigned(run, (await stampKey(io.cwd)).key, horizonFromEnv())).stamp,
    ...page,
  }).catch(portTaken(c.port));
  io.out(`Prova dashboard on ${running.url}\nRuns from ${store.dir}\n`);
  if (!app) io.out('To run your app from it, start it with the app: prova dashboard my-app.ts\n');
  await (io.stop ?? new Promise<never>(() => {}));
  await running.close();
  return 0;
}

async function list(io: CliIo): Promise<number> {
  const core = coreScenarios(
    loadConfig({
      PROVA_PUBLIC_URL: ANCHOR_URL,
      ...newKeys().env,
    }),
  );
  const { scenarios } = await setup(io);
  for (const s of [...core, ...scenarios])
    io.out(`${s.code.padEnd(4)} ${s.id.padEnd(26)} ${s.does}; a good app ${s.expect}\n`);
  return 0;
}

function init(file: string, io: CliIo): number {
  const path = resolve(io.cwd, file);
  if (existsSync(path)) throw new UsageError(`${path} already exists: pick another name`);
  writeFileSync(path, APP_TEMPLATE);
  io.out(`Wrote ${path}\nFill in run(), then: prova run ${file}\n`);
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
        return await list(io);
      case 'verify':
        return await verify(command, io);
      case 'stamp':
        return await stamp(command, io);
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
