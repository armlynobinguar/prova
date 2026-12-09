import type { AnchorConfig } from '../config.ts';
import type { Sep9Field } from './fields.ts';

/** Where a complete customer ends up once processing is over. */
export type KycOutcome = { status: 'ACCEPTED' } | { status: 'REJECTED'; message: string };

/**
 * How the mock KYC desk behaves. Every answer SEP-12 gives follows from these
 * rules, the customer's fields and the clock, so a run is repeatable.
 *
 * The object is read on every request: a scenario (Day 4) changes behaviour by
 * changing these values, without restarting the anchor.
 */
export interface KycRules {
  /** Seconds a complete customer stays PROCESSING before the outcome. 0 decides at once. */
  processingSeconds: number;
  /** The outcome for every customer, unless one of the maps below says otherwise. */
  outcome: KycOutcome;
  /** Outcome per customer type, e.g. accept senders but reject receivers. */
  outcomeByType: Record<string, KycOutcome>;
  /** Outcome per Stellar account (G...). Wins over the type and the default. */
  outcomeByAccount: Record<string, KycOutcome>;
  /**
   * Fields whose first submitted value is rejected with this error. The customer
   * goes back to NEEDS_INFO with the field marked REJECTED, and a new value is accepted.
   */
  rejectFields: Record<string, string>;
  /** Fields that count only once confirmed with `<field>_verification`. */
  verifyFields: Sep9Field[];
  /** The code that confirms a field in `verifyFields`. */
  verificationCode: string;
  /** Fields demanded on top of the type's own, per type. */
  extraRequired: Record<string, Sep9Field[]>;
}

export function defaultKycRules(overrides: Partial<KycRules> = {}): KycRules {
  return {
    processingSeconds: 0,
    outcome: { status: 'ACCEPTED' },
    outcomeByType: {},
    outcomeByAccount: {},
    rejectFields: {},
    verifyFields: [],
    verificationCode: '123456',
    extraRequired: {},
    ...overrides,
  };
}

/** The rules a fresh anchor starts with, from PROVA_KYC_* settings. */
export function kycRulesFromConfig(config: AnchorConfig): KycRules {
  return defaultKycRules({
    processingSeconds: config.kycProcessingSeconds,
    outcome:
      config.kycOutcome === 'REJECTED'
        ? { status: 'REJECTED', message: 'Rejected by Prova: PROVA_KYC_OUTCOME is REJECTED' }
        : { status: 'ACCEPTED' },
  });
}

/** The outcome that applies to one customer: account first, then type, then the default. */
export function outcomeFor(rules: KycRules, account: string, type: string): KycOutcome {
  return rules.outcomeByAccount[account] ?? rules.outcomeByType[type] ?? rules.outcome;
}
