/** How a transfer ends once the anchor has done its part. `stuck` never ends: it stays pending_anchor. */
export type SettleOutcome =
  | { status: 'completed' }
  | { status: 'refunded'; message: string }
  | { status: 'error'; message: string }
  | { status: 'stuck' };

/**
 * How Prova's SEP-24 and SEP-6 desk behaves. Read on every request and every
 * tick, so a scenario changes behaviour by changing these values.
 */
export interface TransferRules {
  /** Smallest and largest amount, as decimal strings, for deposits and withdrawals alike. */
  minAmount: string;
  maxAmount: string;
  /** The fee on every transfer, in the asset paid in. */
  feeFixed: string;
  /** Asset codes that can't be deposited, or withdrawn. GET /info says enabled: false for them. */
  depositDisabled: string[];
  withdrawDisabled: string[];
  /** SEP-24: seconds the interactive URL opens the page for. */
  interactiveTtlSeconds: number;
  /** SEP-24: seconds a transaction may stay incomplete (the user never finishes the page) before it expires. */
  incompleteTtlSeconds: number;
  /** Seconds a transfer waits in pending_user_transfer_start for the user's funds before it expires. */
  userTransferTtlSeconds: number;
  /** Deposits: seconds after pending_user_transfer_start until the user's fiat arrives. */
  fiatArrivalSeconds: number;
  /** Seconds a transfer stays pending_anchor before its outcome. */
  processingSeconds: number;
  /** Where a transfer ends up after processing. */
  outcome: SettleOutcome;
  /** SEP-6: SEP-9 fields the account must have given through SEP-12 before a deposit or withdrawal. */
  kycFields: string[];
  /** SEP-24: fields the interactive page asks for on a second screen, after name and email. */
  pageFields: string[];
  /** SEP-6: fields asked for mid-flow, through pending_customer_info_update, once the funds arrive. */
  infoUpdateFields: string[];
  /** A withdrawal paid with another amount: `error` fails it, `accept` takes what arrived. */
  amountMismatch: 'error' | 'accept';
  /** How many times each on_change_callback is sent. */
  callbackCopies: number;
}

export function defaultTransferRules(overrides: Partial<TransferRules> = {}): TransferRules {
  return {
    minAmount: '1',
    maxAmount: '10000',
    feeFixed: '0.5',
    depositDisabled: [],
    withdrawDisabled: [],
    interactiveTtlSeconds: 300,
    incompleteTtlSeconds: 3600,
    userTransferTtlSeconds: 86_400,
    fiatArrivalSeconds: 0,
    processingSeconds: 0,
    outcome: { status: 'completed' },
    kycFields: [],
    pageFields: [],
    infoUpdateFields: [],
    amountMismatch: 'error',
    callbackCopies: 1,
    ...overrides,
  };
}
