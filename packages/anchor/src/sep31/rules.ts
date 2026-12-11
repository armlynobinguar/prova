import type { AnchorConfig } from '../config.ts';

/** How a paid transaction ends once the payout is done. */
export type PayoutOutcome =
  { status: 'completed' } | { status: 'error'; message: string } | { status: 'refunded'; message: string };

/**
 * How the mock SEP-31 desk behaves. Like the KYC rules, it is read on every
 * request and every tick, so a scenario (Day 4) changes behaviour by changing
 * these values without restarting the anchor.
 */
export interface Sep31Rules {
  /** Smallest and largest `amount`, as decimal strings in the Stellar asset. */
  minAmount: string;
  maxAmount: string;
  /** Refuse POST /transactions without a `quote_id`. */
  quotesRequired: boolean;
  /** Seconds a paid transaction stays pending_receiver. */
  deliverySeconds: number;
  /** Where a paid transaction ends up after delivery. */
  payout: PayoutOutcome;
  /**
   * A payment for a different amount than `amount_in`. `error` fails the
   * transaction; `accept` takes what arrived, as some anchors do.
   */
  amountMismatch: 'error' | 'accept';
  /**
   * How many times each callback is sent. Anchors retry, so a sender must cope
   * with the same status arriving twice: 2 tests that it acts once.
   */
  callbackCopies: number;
}

export function defaultSep31Rules(overrides: Partial<Sep31Rules> = {}): Sep31Rules {
  return {
    minAmount: '1',
    maxAmount: '10000',
    quotesRequired: false,
    deliverySeconds: 0,
    payout: { status: 'completed' },
    amountMismatch: 'error',
    callbackCopies: 1,
    ...overrides,
  };
}

/** The rules the PROVA_SEP31_* and PROVA_DELIVERY_SECONDS settings describe. */
export function sep31RulesFromConfig(config: AnchorConfig): Sep31Rules {
  return defaultSep31Rules({
    minAmount: config.sep31MinAmount,
    maxAmount: config.sep31MaxAmount,
    deliverySeconds: config.deliverySeconds,
  });
}
