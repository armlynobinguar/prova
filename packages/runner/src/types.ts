import type {
  CallbackRecord,
  CallRecord,
  PaymentRecord,
  StepRecord,
  TransactionView,
  TransferSep,
  TransferView,
} from '@prova/anchor';
import type { Keypair } from '@stellar/stellar-sdk';
import type { OrderEntry } from './order.ts';
import type { WarpRecord } from './pacing.ts';

/** What your app tells Prova it did, so a check can hold it to the scenario's `expect`. */
export interface Note {
  at: number;
  /**
   * `status`: the app acted on a transaction status (showed it, updated its records).
   * `told-user`: the app showed the user a message. `gave-up`: the app stopped trying.
   * Anything else is kept as is, for the report.
   */
  kind: 'status' | 'told-user' | 'gave-up' | (string & {});
  detail: string;
}

/** A callback the anchor sent to your app during the run. */
export interface DeliveredCallback {
  at: number;
  url: string;
  /** The callback body, parsed. */
  body: unknown;
  signature: string | null;
}

/** Everything your app gets for one scenario run. */
export interface RunContext {
  /** The mock anchor's home, e.g. https://anchor.prova.test. Its stellar.toml is at /.well-known/stellar.toml. */
  baseUrl: string;
  /** A fetch that reaches the mock anchor. Use it for every request to the anchor. */
  fetch: typeof fetch;
  /** The test account your app signs SEP-10 challenges with. */
  keypair: Keypair;
  /** Where the anchor sends status callbacks for this run (SEP-31's PUT callback, SEP-24 and SEP-6's on_change_callback). */
  callbackUrl: string;
  /** Wait like this instead of setTimeout: the runner moves a virtual clock, so waits are instant. */
  sleep: (ms: number) => Promise<void>;
  /** The time your app should use, in ms. Moves with `sleep`. */
  now: () => number;
  /**
   * Pays a SEP-31 transaction or a SEP-24 or SEP-6 withdrawal the way Horizon would report it: no wallet, no funds.
   * Pass exactly what the anchor asked for, or anything else to see it refused.
   */
  pay: (payment: {
    to: string;
    amount: string;
    memo?: string;
    memoType?: string;
    asset?: string;
  }) => Promise<PaymentRecord>;
  /** Tells Prova what your app did. Checks read these. */
  note: (kind: Note['kind'], detail: string) => void;
  /** Which scenario is running. A real app ignores this; it is here for logs. */
  scenario: { id: string; name: string };
}

/** Your app, as Prova runs it: one call to `run` per scenario, against a fresh anchor. */
export interface AppUnderTest {
  name: string;
  run(ctx: RunContext): Promise<void>;
  /** Receives SEP-31 callbacks sent to `ctx.callbackUrl`. Return the HTTP status to answer with (200 by default). */
  onCallback?(body: unknown, ctx: RunContext): Promise<number | void> | number | void;
}

/** What Prova saw during one scenario run. */
export interface Evidence {
  /** Every request your app made to the anchor, oldest first. */
  calls: CallRecord[];
  /** Every scenario step that fired, with what it changed. */
  steps: StepRecord[];
  /** Every callback the anchor sent, copies included, oldest first. */
  callbacks: CallbackRecord[];
  /** Callbacks that reached your app's `onCallback`. */
  delivered: DeliveredCallback[];
  /** Payments made with `ctx.pay`, and what the anchor did with them. */
  payments: PaymentRecord[];
  /** Every SEP-31 transaction at the end of the run, with its status history. */
  transactions: (TransactionView & { history: { status: string; at: number; message?: string }[] })[];
  /** Every SEP-24 and SEP-6 deposit and withdrawal at the end of the run. Missing from reports made before they were kept. */
  transfers?: (TransferView & {
    sep: TransferSep;
    history: { status: string; at: number; message?: string }[];
  })[];
  /** What your app said it did. */
  notes: Note[];
  /** Pauses Prova added to the run, like a user waiting between screens. */
  warps: WarpRecord[];
  /** Everything above in the order it happened. Missing from reports made before it was kept. */
  order?: OrderEntry[];
  /** What your app threw, if it threw. */
  error: string | null;
  /** True when the app was still running at the time limit. */
  timedOut: boolean;
}

/** Struck: your app did what a good app does. Refused: it didn't. */
export type Verdict = 'struck' | 'refused';

export interface CheckResult {
  verdict: Verdict;
  /** Why, in one sentence a developer can act on. */
  reason: string;
  /** The facts behind the verdict, each a line citing calls, steps or callbacks. */
  cited: string[];
}

export interface ScenarioResult extends CheckResult {
  id: string;
  code: string;
  group: string;
  name: string;
  does: string;
  expect: string;
  /** True for a scenario you wrote, not one of Prova's. */
  custom?: boolean;
  /** Real time the run took, in ms. */
  durationMs: number;
  /** Virtual time that passed during the run, in ms. */
  virtualMs: number;
  evidence: Evidence;
}

export interface RunReport {
  /** Bumped when the report's shape changes. */
  version: 1;
  app: string;
  startedAt: string;
  durationMs: number;
  struck: number;
  refused: number;
  results: ScenarioResult[];
}
