import { Keypair } from '@stellar/stellar-sdk';
import type { ScenarioResult } from '../types.ts';
import type { WarpRecord } from '../pacing.ts';
import { unchecked } from './finding.ts';
import { ProbeHttp } from './http.ts';
import type { Inbox } from './inbox.ts';
import { parseTarget } from './target.ts';
import type { Finding, Learned, Probe, ProbeContext, ProbeReport, Unchecked } from './types.ts';

export interface ProbeOptions {
  /** A home domain or URL, e.g. testanchor.stellar.org. */
  target: string;
  /** Defaults to the global fetch. Tests pass one that reaches an anchor in the same process. */
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** The longest Prova waits for a challenge or quote to expire (default 30 s). */
  maxWaitMs?: number;
  /** Where callbacks land, or null when the anchor can't reach Prova. */
  inbox?: Inbox | null;
  /** How long to wait for a callback, in real ms (default 10 s). */
  callbackWaitMs?: number;
  /** Fund the throwaway account with Friendbot first. Off unless asked. */
  fund?: boolean;
  friendbotUrl?: string;
  /** The account to log in as. A fresh one by default; its secret is never kept. */
  keypair?: Keypair;
  /** Probe ids or prefixes, like sep10 or sep38.expired. Probes the chosen ones need run too. */
  only?: string[];
  /** Real time each request gets, in ms (default 15 s). */
  timeoutMs?: number;
  /** Told about each probe as it finishes. */
  onResult?: (r: ScenarioResult | Unchecked, verdict: Finding['verdict']) => void;
  /** Told about things worth a line that aren't verdicts, like funding the account. */
  onNote?: (line: string) => void;
}

export const FRIENDBOT_URL = 'https://friendbot.stellar.org';

const realSleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function learnedAtStart(): Learned {
  return {
    toml: null,
    tomlCall: null,
    signingKey: null,
    endpoints: {},
    challenge: null,
    signedChallenge: null,
    token: null,
    sep31: null,
    sep38: null,
    fields: { sender: null, receiver: null },
    customers: { sender: null, senderStatus: null, receiver: null, receiverStatus: null },
    transaction: null,
    callback: null,
  };
}

/** Whether `--only` picked this probe: by id, by a prefix like sep10, or by code. */
export function picked(probe: Probe, only: readonly string[]): boolean {
  if (only.length === 0) return true;
  return only.some((o) => o === probe.id || o === probe.code || probe.id.startsWith(`${o}.`));
}

/** Asks Friendbot to fund a Testnet account. Never throws: a failure is a line to print. */
async function fund(http: ProbeHttp, base: string, account: string): Promise<{ ok: boolean; line: string }> {
  const reply = await http.send('Friendbot', 'GET', `${base.replace(/\/+$/, '')}/`, {
    query: { addr: account },
  });
  http.take();
  if (reply.status >= 200 && reply.status < 300)
    return { ok: true, line: `Funded ${account} with Friendbot` };
  return {
    ok: false,
    line: `Friendbot didn’t fund ${account} (${reply.error ?? reply.status}): carrying on unfunded`,
  };
}

/**
 * Runs the probes against a real anchor's Testnet deployment, in order, and
 * gives each one a verdict with the requests behind it. It never touches the
 * public network: the SEP-1 probes stop the run when the toml names another.
 */
export async function runProbes(probes: readonly Probe[], o: ProbeOptions): Promise<ProbeReport> {
  const target = parseTarget(o.target);
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? realSleep;
  const maxWaitMs = o.maxWaitMs ?? 30_000;
  const keypair = o.keypair ?? Keypair.random();
  const http = new ProbeHttp(o.fetch ?? fetch, now, o.timeoutMs ?? 15_000);
  const only = o.only ?? [];
  let warps: WarpRecord[] = [];
  const ctx: ProbeContext = {
    target,
    http,
    keypair,
    now,
    sleep,
    maxWaitMs,
    inbox: o.inbox ?? null,
    callbackWaitMs: o.callbackWaitMs ?? 10_000,
    learned: learnedAtStart(),
    wait: async (ms, why) => {
      warps.push({ at: now(), seconds: Math.round(ms / 100) / 10, why });
      await sleep(ms);
    },
  };

  const startedAt = new Date().toISOString();
  const began = performance.now();
  const results: ScenarioResult[] = [];
  const skipped: Unchecked[] = [];
  let stopped: string | null = null;
  let funded = false;
  let fundTried = false;

  for (const probe of probes) {
    if (!picked(probe, only) && !probe.feeds) continue;
    if (o.fund && !fundTried && !stopped && probe.group !== 'SEP-1') {
      fundTried = true;
      const f = await fund(http, o.friendbotUrl ?? FRIENDBOT_URL, keypair.publicKey());
      funded = f.ok;
      o.onNote?.(f.line);
    }
    http.take();
    warps = [];
    const real = performance.now();
    const virtual = now();
    let finding: Finding;
    if (stopped) finding = unchecked(`Prova stopped before this probe: ${stopped}`);
    else {
      try {
        finding = await probe.run(ctx);
      } catch (e) {
        finding = unchecked(
          `Prova couldn’t finish this probe: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
    if (finding.stop && !stopped) stopped = finding.reason;
    const calls = [...(finding.calls ?? []), ...http.take()];
    const base = {
      id: probe.id,
      code: probe.code,
      group: probe.group,
      name: probe.name,
      does: probe.does,
      expect: probe.expect,
      reason: finding.reason,
      cited: finding.cited ?? [],
    };
    if (finding.verdict === 'unchecked') {
      const u: Unchecked = { ...base, calls };
      skipped.push(u);
      o.onResult?.(u, 'unchecked');
      continue;
    }
    const result: ScenarioResult = {
      ...base,
      verdict: finding.verdict,
      durationMs: Math.round(performance.now() - real),
      virtualMs: now() - virtual,
      evidence: {
        calls,
        steps: [],
        callbacks: [],
        delivered: [],
        payments: [],
        transactions: [],
        notes: [],
        warps,
        error: null,
        timedOut: false,
      },
    };
    results.push(result);
    o.onResult?.(result, finding.verdict);
  }

  return {
    version: 1,
    app: `${target.homeDomain} on Testnet`,
    startedAt,
    durationMs: Math.round(performance.now() - began),
    struck: results.filter((r) => r.verdict === 'struck').length,
    refused: results.filter((r) => r.verdict === 'refused').length,
    results,
    probe: {
      target: target.input,
      homeDomain: target.homeDomain,
      tomlUrl: target.tomlUrl,
      network: ctx.learned.toml?.NETWORK_PASSPHRASE ?? null,
      signingKey: ctx.learned.signingKey,
      account: keypair.publicKey(),
      funded,
      maxWaitMs,
      callbackUrl: ctx.inbox?.url ?? null,
      unchecked: skipped,
      stopped,
    },
  };
}
