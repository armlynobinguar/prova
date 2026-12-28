import type { PaymentRecord, Scenario } from '@prova/anchor';
import { Keypair } from '@stellar/stellar-sdk';
import { bridgeFetch } from './bridge.ts';
import { VirtualClock } from './clock.ts';
import { ANCHOR_URL, APP_URL, createHarness } from './harness.ts';
import { RunOrder } from './order.ts';
import { pacer, WARPS } from './pacing.ts';
import type { CustomScenario } from './setup/scenario.ts';
import type { AppUnderTest, DeliveredCallback, Evidence, Note, RunContext } from './types.ts';

export interface RunOptions {
  /** Real time an app gets per scenario before it is stopped. Default 15 s. */
  timeoutMs?: number;
  /** Anchor settings, as PROVA_* environment variables. */
  env?: Record<string, string>;
  /** Where the virtual clock starts. */
  clockStart?: number;
  /** Scenarios you wrote, runnable by id next to the core ones. */
  scenarios?: CustomScenario[];
}

export interface ScenarioRun {
  scenario: Scenario;
  evidence: Evidence;
  durationMs: number;
  virtualMs: number;
}

const ALL = 10_000;

class RunStopped extends Error {
  constructor() {
    super('The run was stopped at its time limit');
  }
}

/**
 * Runs `app` against one scenario on a fresh anchor: starts the scenario, lets
 * the app do its whole flow, stops the scenario, and keeps everything that
 * happened as evidence for the scenario's check.
 */
export async function runScenario(
  app: AppUnderTest,
  scenarioId: string,
  o: RunOptions = {},
): Promise<ScenarioRun> {
  const clock = new VirtualClock(o.clockStart);
  const started = Date.now();
  const virtualStart = clock.now();
  const notes: Note[] = [];
  const delivered: DeliveredCallback[] = [];
  let stopped = false;
  let ctx: RunContext | null = null;

  // Steps are read from the harness, which needs the order first: nothing fires until it's there.
  const order = new RunOrder(() => harness.scenarios.log().length);
  const harness = createHarness({
    clock,
    onCall: (call) => order.add(`call:${call.id}`),
    onCallback: (id) => order.add(`callback:${id}`),
    ...(o.env ? { env: o.env } : {}),
    ...(o.scenarios?.length ? { extra: o.scenarios } : {}),
    deliver: async (url, init) => {
      const text = typeof init.body === 'string' ? init.body : '';
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {
        // Kept as text: the check will say the callback wasn't JSON.
      }
      const headers = new Headers(init.headers);
      delivered.push({ at: clock.now(), url, body, signature: headers.get('signature') });
      if (!app.onCallback || !ctx) return 200;
      const status = await app.onCallback(body, ctx);
      return typeof status === 'number' ? status : 200;
    },
  });

  const scenario = harness.scenarios.find(scenarioId);
  if (!scenario) {
    harness.dispose();
    throw new Error(`No scenario called ${scenarioId}`);
  }

  // A scenario judged like a core one gets the same pauses: its check relies on them.
  const pace = pacer(clock, WARPS[(scenario as CustomScenario).checkAs ?? scenario.id]);
  const anchorFetch = bridgeFetch(harness.app, ANCHOR_URL, (req, res) => {
    const before = pace.records.length;
    pace.after(req, res);
    for (let i = before; i < pace.records.length; i++) order.add(`warp:${i}`);
  });

  ctx = {
    baseUrl: ANCHOR_URL,
    fetch: async (input, init) => {
      if (stopped) throw new RunStopped();
      return anchorFetch(input, init);
    },
    keypair: Keypair.random(),
    callbackUrl: `${APP_URL}/callbacks/${scenario.id}`,
    sleep: async (ms) => {
      if (stopped) throw new RunStopped();
      await clock.sleep(ms);
    },
    now: clock.now,
    pay: async (p) => {
      // A payment's callbacks go out before it is logged, so its place is held from the start.
      const placed = order.hold();
      const res = await harness.app.request('/_prova/payments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          to: p.to,
          amount: p.amount,
          ...(p.memo !== undefined ? { memo: p.memo } : {}),
          ...(p.memoType !== undefined ? { memo_type: p.memoType } : {}),
          ...(p.asset !== undefined ? { asset: p.asset } : {}),
        }),
      });
      if (!res.ok)
        throw new Error(`Prova refused the payment: ${((await res.json()) as { error?: string }).error}`);
      const record = (await res.json()) as PaymentRecord;
      placed(`payment:${record.payment.id}`);
      return record;
    },
    note: (kind, detail) => {
      order.add(`note:${notes.length}`);
      notes.push({ at: clock.now(), kind, detail });
    },
    scenario: { id: scenario.id, name: scenario.name },
  };

  harness.scenarios.start(scenario.id);
  let error: string | null = null;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), o.timeoutMs ?? 15_000);
  });
  const outcome = await Promise.race([
    app.run(ctx).then(
      () => 'done' as const,
      (e: unknown) => {
        error = e instanceof Error ? e.message : String(e);
        return 'done' as const;
      },
    ),
    limit,
  ]);
  clearTimeout(timer);
  if (outcome === 'timeout') {
    timedOut = true;
    stopped = true;
  }

  await harness.desk.flush();
  await harness.transfers.flush();
  harness.desk.tick();
  harness.transfers.tick();
  harness.scenarios.stop();

  const evidence: Evidence = {
    calls: harness.calls.list({ limit: ALL }).reverse(),
    steps: [...harness.scenarios.log()],
    callbacks: harness.callbacks.list(ALL).reverse(),
    delivered,
    payments: harness.payments.list(ALL).reverse(),
    transactions: harness.transactions
      .list()
      .map((tx) => ({ ...harness.desk.view(tx), history: tx.history })),
    transfers: harness.transferStore
      .list()
      .map((tx) => ({ ...harness.transfers.view(tx), sep: tx.sep, history: tx.history })),
    notes,
    warps: pace.records,
    order: order.list(),
    error,
    timedOut,
  };
  harness.dispose();
  return { scenario, evidence, durationMs: Date.now() - started, virtualMs: clock.now() - virtualStart };
}
