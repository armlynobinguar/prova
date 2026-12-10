import { Keypair } from '@stellar/stellar-base';
import type { AnchorInfo } from './toml.ts';

/** What the visitor picks before running the walkthrough. */
export interface Options {
  /** USDC to send, as a decimal string. */
  amount: string;
  /** What the receiver gets: a fiat currency through a SEP-38 quote, or USDC as is. */
  payout: 'iso4217:PHP' | 'iso4217:MXN' | 'iso4217:USD' | 'usdc';
  deliveryMethod: 'bank_account' | 'cash_pickup';
  /** How the simulated payment is made, to see the happy path or a refusal. */
  payment: 'exact' | 'short' | 'no-memo';
}

export const DEFAULT_OPTIONS: Options = {
  amount: '100',
  payout: 'iso4217:PHP',
  deliveryMethod: 'bank_account',
  payment: 'exact',
};

export interface QuoteSummary {
  id: string;
  expiresAt: string;
  sellAmount: string;
  buyAmount: string;
  buyAsset: string;
  price: string;
  fee: string;
}

export interface TransferSummary {
  id: string;
  account: string;
  memoType: string;
  memo: string;
}

/** Everything the walkthrough learned so far. Each step reads what earlier steps left. */
export interface Session {
  keypair: Keypair;
  options: Options;
  anchor: AnchorInfo | null;
  token: string | null;
  senderId: string | null;
  receiverId: string | null;
  quote: QuoteSummary | null;
  transfer: TransferSummary | null;
  /** Statuses the transaction went through, as GET /transactions showed them. */
  statuses: string[];
  /** The last status_message, when the anchor gave one. */
  statusMessage: string | null;
}

/** A fresh session with a new random test keypair. It holds no funds and never needs any. */
export function newSession(options: Partial<Options> = {}, keypair = Keypair.random()): Session {
  return {
    keypair,
    options: { ...DEFAULT_OPTIONS, ...options },
    anchor: null,
    token: null,
    senderId: null,
    receiverId: null,
    quote: null,
    transfer: null,
    statuses: [],
    statusMessage: null,
  };
}
