/**
 * Deposits and withdrawals, as SEP-24 (interactive) and SEP-6 (programmatic)
 * share them. Both SEPs use one transaction object and one list of statuses,
 * so Prova keeps one model and shows it through either.
 */

export type TransferSep = 'SEP-24' | 'SEP-6';
export type TransferKind = 'deposit' | 'withdrawal';

/** Every status SEP-24 and SEP-6 define. Prova plays the ones in `NEXT` (flow.ts). */
export type TransferStatus =
  | 'incomplete'
  | 'pending_user_transfer_start'
  | 'pending_user_transfer_complete'
  | 'pending_external'
  | 'pending_anchor'
  | 'on_hold'
  | 'pending_stellar'
  | 'pending_trust'
  | 'pending_user'
  | 'pending_customer_info_update'
  | 'completed'
  | 'refunded'
  | 'expired'
  | 'no_market'
  | 'too_small'
  | 'too_large'
  | 'error';

export const TRANSFER_STATUSES: readonly TransferStatus[] = [
  'incomplete',
  'pending_user_transfer_start',
  'pending_user_transfer_complete',
  'pending_external',
  'pending_anchor',
  'on_hold',
  'pending_stellar',
  'pending_trust',
  'pending_user',
  'pending_customer_info_update',
  'completed',
  'refunded',
  'expired',
  'no_market',
  'too_small',
  'too_large',
  'error',
];

/** Statuses nothing follows. A wallet stops polling at these. */
export const TRANSFER_FINAL: readonly TransferStatus[] = [
  'completed',
  'refunded',
  'expired',
  'no_market',
  'too_small',
  'too_large',
  'error',
];

export interface TransferChange {
  status: TransferStatus;
  at: number;
  message?: string;
}

/** One SEP-6 deposit instruction, keyed by a SEP-9 financial account field. */
export interface Instruction {
  value: string;
  description: string;
}

export interface Refunds {
  amountRefunded: string;
  amountFee: string;
  payments: { id: string; idType: 'stellar' | 'external'; amount: string; fee: string }[];
}

/** A deposit or withdrawal as Prova holds it. Times are ms since epoch. */
export interface Transfer {
  id: string;
  sep: TransferSep;
  kind: TransferKind;
  /** The SEP-10 subject that started it. Only that subject can read it. */
  sub: string;
  /** The Stellar account funds go to (deposit) or come from (withdrawal). */
  account: string;
  status: TransferStatus;
  /** When it entered its status: the clocks for expiry and processing run from here. */
  statusAt: number;
  message: string | null;
  assetCode: string;
  /** SEP-38 form, e.g. stellar:USDC:G... */
  asset: string;
  /** Null until the user says how much: on the interactive page, or never for SEP-6 without `amount`. */
  amountIn: string | null;
  amountOut: string | null;
  amountFee: string | null;
  /** The memo a deposit is sent to the user's account with, if the wallet gave one. */
  depositMemo: string | null;
  depositMemoType: string | null;
  /** Where and with which memo the user pays a withdrawal. Set once it waits for that payment. */
  withdrawAnchorAccount: string | null;
  withdrawMemo: string | null;
  withdrawMemoType: 'id' | null;
  fundingMethod: string | null;
  /** SEP-6 deposits: how to send the fiat. */
  instructions: Record<string, Instruction> | null;
  /** SEP-24: the one-time token in the interactive URL, and when it stops opening the page. */
  interactiveToken: string | null;
  interactiveExpiresAt: number | null;
  /** SEP-24: what the user typed on the page so far. */
  answers: Record<string, string>;
  /** SEP-6: the SEP-9 fields the anchor asked for in pending_customer_info_update. */
  requiredInfo: string[];
  requiredInfoMessage: string | null;
  stellarTransactionId: string | null;
  externalTransactionId: string | null;
  refunds: Refunds | null;
  /** Where status changes are POSTed (on_change_callback). */
  callbackUrl: string | null;
  quoteId: string | null;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  history: TransferChange[];
}

/** The `transaction` object of GET /transaction, in SEP-24 and SEP-6 field names. */
export interface TransferView {
  id: string;
  kind: TransferKind;
  status: TransferStatus;
  status_eta?: number;
  more_info_url: string;
  amount_in?: string;
  amount_in_asset?: string;
  amount_out?: string;
  amount_out_asset?: string;
  amount_fee?: string;
  amount_fee_asset?: string;
  fee_details?: { total: string; asset: string };
  quote_id?: string;
  from?: string;
  to?: string;
  started_at: string;
  updated_at: string;
  completed_at?: string;
  user_action_required_by?: string;
  stellar_transaction_id?: string;
  external_transaction_id?: string;
  message?: string;
  refunded: boolean;
  refunds?: {
    amount_refunded: string;
    amount_fee: string;
    payments: { id: string; id_type: 'stellar' | 'external'; amount: string; fee: string }[];
  };
  deposit_memo?: string;
  deposit_memo_type?: string;
  withdraw_anchor_account?: string;
  withdraw_memo?: string;
  withdraw_memo_type?: string;
  /** SEP-6 only. */
  instructions?: Record<string, Instruction>;
  required_info_message?: string;
  required_customer_info_updates?: string[];
  required_info_updates?: Record<string, { description: string }>;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** The off-chain side of a transfer, as SEP-24 and SEP-6 name it in `from` and `to`. */
const BANK = 'bank_account';

/**
 * The transaction as SEP-24 or SEP-6 shows it. `etaSeconds` is how long the
 * anchor still expects to take, while it is pending_anchor.
 */
export function viewTransfer(
  tx: Transfer,
  o: { publicUrl: string; fiatAsset: string; etaSeconds: number | null },
): TransferView {
  const deposit = tx.kind === 'deposit';
  const view: TransferView = {
    id: tx.id,
    kind: tx.kind,
    status: tx.status,
    more_info_url: `${o.publicUrl}/sep24/more_info?id=${tx.id}`,
    started_at: iso(tx.createdAt),
    updated_at: iso(tx.updatedAt),
    refunded: tx.status === 'refunded',
  };
  if (o.etaSeconds !== null) view.status_eta = o.etaSeconds;
  if (tx.amountIn !== null) {
    view.amount_in = tx.amountIn;
    view.amount_in_asset = deposit ? o.fiatAsset : tx.asset;
  }
  if (tx.amountOut !== null) {
    view.amount_out = tx.amountOut;
    view.amount_out_asset = deposit ? tx.asset : o.fiatAsset;
  }
  if (tx.amountFee !== null) {
    view.amount_fee = tx.amountFee;
    view.amount_fee_asset = deposit ? o.fiatAsset : tx.asset;
    view.fee_details = { total: tx.amountFee, asset: view.amount_fee_asset };
  }
  if (tx.quoteId) view.quote_id = tx.quoteId;
  if (deposit) {
    view.from = BANK;
    view.to = tx.account;
  } else {
    view.from = tx.account;
    view.to = BANK;
  }
  if (tx.completedAt !== null) view.completed_at = iso(tx.completedAt);
  if (tx.stellarTransactionId) view.stellar_transaction_id = tx.stellarTransactionId;
  if (tx.externalTransactionId) view.external_transaction_id = tx.externalTransactionId;
  if (tx.message) view.message = tx.message;
  if (tx.refunds) {
    view.refunds = {
      amount_refunded: tx.refunds.amountRefunded,
      amount_fee: tx.refunds.amountFee,
      payments: tx.refunds.payments.map((p) => ({
        id: p.id,
        id_type: p.idType,
        amount: p.amount,
        fee: p.fee,
      })),
    };
  }
  if (tx.depositMemo) view.deposit_memo = tx.depositMemo;
  if (tx.depositMemoType) view.deposit_memo_type = tx.depositMemoType;
  if (tx.withdrawAnchorAccount) view.withdraw_anchor_account = tx.withdrawAnchorAccount;
  if (tx.withdrawMemo) view.withdraw_memo = tx.withdrawMemo;
  if (tx.withdrawMemoType) view.withdraw_memo_type = tx.withdrawMemoType;
  if (tx.sep === 'SEP-6') {
    if (tx.instructions) view.instructions = tx.instructions;
    if (tx.status === 'pending_customer_info_update' && tx.requiredInfo.length > 0) {
      view.required_info_message = tx.requiredInfoMessage ?? 'The anchor needs more information';
      view.required_customer_info_updates = [...tx.requiredInfo];
    }
  }
  return view;
}
