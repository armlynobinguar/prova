import { writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { toJson } from '../report/json.ts';
import { COLOURS, PLAIN } from '../report/text.ts';
import { probeHtml } from '../probe/html.ts';
import { listen, type Listening } from '../probe/inbox.ts';
import { PROBES } from '../probe/probes/index.ts';
import { probeJunit, probeLine, probeMarkdown, probeRefusals, probeTotals } from '../probe/report.ts';
import { runProbes } from '../probe/run.ts';
import { isAllowedUrl, parseTarget, TargetError } from '../probe/target.ts';
import type { ProbeReport } from '../probe/types.ts';
import { originOf } from '../runs/origin.ts';
import { RunStore } from '../runs/store.ts';
import type { StoredRun } from '../runs/types.ts';
import { reportKey } from '../sign/keys.ts';
import { UsageError, type Command } from './args.ts';
import type { CliIo } from './main.ts';

type ProbeCommand = Extract<Command, { kind: 'probe' }>;

/** Checks the anchor and the callback URL before anything is sent. */
function checkTargets(c: ProbeCommand) {
  try {
    const target = parseTarget(c.target);
    if (c.callbackUrl !== null && !isAllowedUrl(c.callbackUrl))
      throw new UsageError('--callback-url must be an https URL (or http on localhost)');
    return target;
  } catch (e) {
    if (e instanceof TargetError) throw new UsageError(e.message);
    throw e;
  }
}

/**
 * Reverse mode: probes a real anchor's Testnet deployment against the SEPs and
 * reports what it struck, refused and couldn't check, with the requests behind
 * each. Reports and kept runs are signed like a run's.
 */
export async function probe(c: ProbeCommand, io: CliIo): Promise<number> {
  const target = checkTargets(c);
  const paint = io.colour ? COLOURS : PLAIN;
  // A remote anchor can only call back through a tunnel; one on this machine reaches the receiver directly.
  let receiver: Listening | null = null;
  if (target.local || c.callbackUrl !== null)
    receiver = await listen({ port: c.callbackPort, publicUrl: c.callbackUrl, now: Date.now }).catch(
      (e: unknown) => {
        if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE')
          throw new UsageError(`Port ${c.callbackPort} is taken: pass another with --callback-port`);
        throw e;
      },
    );
  if (!c.quiet) {
    io.out(`Probing ${target.homeDomain} on Testnet, from ${target.tomlUrl}\n`);
    if (receiver)
      io.out(
        `Callbacks to ${receiver.inbox.url}${c.callbackUrl ? ` (tunnel to port ${receiver.port})` : ''}\n`,
      );
    io.out('\n');
  }
  let report: ProbeReport;
  try {
    report = await runProbes(PROBES, {
      target: c.target,
      ...(io.fetch ? { fetch: io.fetch } : {}),
      maxWaitMs: c.waitMs,
      inbox: receiver?.inbox ?? null,
      callbackWaitMs: c.callbackWaitMs,
      fund: c.fund,
      only: c.only,
      timeoutMs: c.timeoutMs,
      ...(c.quiet ? {} : { onResult: (r, v) => io.out(`${probeLine(r, v, paint)}\n`) }),
      onNote: (line) => (c.quiet ? undefined : io.out(`${paint.dim(line)}\n`)),
    });
  } finally {
    await receiver?.close();
  }
  if (!c.quiet && report.refused > 0) io.out(`\n${probeRefusals(report, paint)}\n`);
  io.out(`\n${probeTotals(report, paint)}\n`);
  if (report.probe.stopped) io.err(`prova: stopped: ${report.probe.stopped}\n`);

  const signing =
    c.sign && (c.json !== null || c.runs !== null)
      ? await reportKey(io.cwd).catch((e: unknown) => {
          throw new UsageError(e instanceof Error ? e.message : String(e));
        })
      : null;
  const key = signing?.key;
  let kept: { run: StoredRun; path: string } | null = null;
  if (c.runs !== null) {
    const dir = resolve(io.cwd, c.runs);
    try {
      const run = await new RunStore(dir).save(report, originOf(io.cwd), key);
      kept = { run, path: join(c.runs, `${run.id}.json`) };
      if (!c.quiet) io.out(`Kept as run ${run.number} in ${dir}\n`);
    } catch (e) {
      io.err(`prova: couldn’t keep the probe in ${dir}: ${e instanceof Error ? e.message : String(e)}\n`);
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
    [c.html, () => probeHtml(report, seal ? { seal } : {})],
    [c.json, () => json!],
    [c.junit, () => probeJunit(report)],
    [c.markdown, () => probeMarkdown(report, seal ? { seal: { ...seal, file: basename(seal.file) } } : {})],
  ] as const) {
    if (!file) continue;
    const path = resolve(io.cwd, file);
    writeFileSync(path, text());
    io.out(`Wrote ${path}\n`);
  }
  if (signing && !c.quiet)
    io.out(
      `Signed as ${signing.key.publicKey()} (${signing.from === 'env' ? 'PROVA_REPORT_SECRET' : signing.file})\n`,
    );
  if (report.probe.stopped) return 2;
  return report.refused > 0 ? 1 : 0;
}
