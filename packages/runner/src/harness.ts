import {
  coreScenarios,
  createAnchor,
  loadConfig,
  MemoryCallbackLog,
  MemoryCallStore,
  MemoryPaymentLog,
  MemoryTransactionStore,
  MemoryTransferStore,
  transferScenarios,
  type AnchorConfig,
  type CallRecord,
  type Scenario,
} from '@prova/anchor';
import { Keypair } from '@stellar/stellar-sdk';
import { randomBytes } from 'node:crypto';
import type { VirtualClock } from './clock.ts';

/** The anchor's home in a run. Nothing resolves it: requests go straight to the app in memory. */
export const ANCHOR_URL = 'https://anchor.prova.test';

/** Where the anchor sends callbacks in a run. The runner hands them to the app's `onCallback`. */
export const APP_URL = 'https://app.prova.test';

export interface HarnessOptions {
  clock: VirtualClock;
  /** Settings on top of Prova's defaults, as PROVA_* environment variables. */
  env?: Record<string, string>;
  /** The scenarios the engine knows. Defaults to the 14 core scenarios and the 14 transfer scenarios. */
  scenarios?: Scenario[];
  /** Scenarios you wrote, known on top of the core ones. */
  extra?: Scenario[];
  /** Where callbacks to APP_URL go. Returns the HTTP status to answer with. */
  deliver?: (url: string, init: RequestInit) => Promise<number>;
  /** Told about each call once the anchor has answered it. */
  onCall?: (call: CallRecord) => void;
  /** Told as each callback starts, with the id its record will have. */
  onCallback?: (id: number) => void;
}

/**
 * A fresh mock anchor for one scenario run: its own keys, stores and logs, on
 * the run's virtual clock. Nothing is shared between runs, so one scenario's
 * customers, quotes or outage can't leak into the next.
 */
export function createHarness(o: HarnessOptions) {
  const config: AnchorConfig = loadConfig({
    PROVA_PUBLIC_URL: ANCHOR_URL,
    PROVA_SIGNING_SECRET: Keypair.random().secret(),
    PROVA_JWT_SECRET: randomBytes(32).toString('hex'),
    ...o.env,
  });
  const calls = new MemoryCallStore();
  const record = calls.record.bind(calls);
  calls.record = (call) => {
    record(call);
    o.onCall?.(call);
  };
  const callbacks = new MemoryCallbackLog();
  const payments = new MemoryPaymentLog();
  const transactions = new MemoryTransactionStore();
  const transferStore = new MemoryTransferStore();

  let sent = 0;
  const sendCallback = async (url: string, init: RequestInit): Promise<Response> => {
    o.onCallback?.(++sent);
    if (url.startsWith(APP_URL) && o.deliver)
      return new Response(null, { status: await o.deliver(url, init) });
    // A callback URL outside the run can't be reached: say so the way a dead host would.
    throw new TypeError(`fetch failed: ${new URL(url).host} is outside the Prova run`);
  };

  const anchor = createAnchor({
    config,
    calls,
    callbacks,
    payments,
    transactions,
    transferStore,
    now: o.clock.now,
    sleep: o.clock.sleep,
    fetch: sendCallback,
    scenarios: o.scenarios ?? [...coreScenarios(config), ...transferScenarios(config), ...(o.extra ?? [])],
  });

  // Timer steps ("after 30 s") and payout delays move with the virtual clock.
  const offClock = o.clock.onAdvance(() => {
    anchor.scenarios.tick();
    anchor.desk.tick();
    anchor.transfers.tick();
  });

  return { ...anchor, config, calls, callbacks, payments, transactions, transferStore, dispose: offClock };
}

export type Harness = ReturnType<typeof createHarness>;
