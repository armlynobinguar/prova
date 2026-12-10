/**
 * SEP-31 transaction statuses Prova uses. `pending_sender` waits for the
 * Stellar payment; `pending_receiver` is the off-chain payout.
 */
export type Sep31Status =
  | 'pending_sender'
  | 'pending_stellar'
  | 'pending_customer_info_update'
  | 'pending_receiver'
  | 'pending_external'
  | 'completed'
  | 'refunded'
  | 'expired'
  | 'error';

export const FINAL_STATUSES: readonly Sep31Status[] = ['completed', 'refunded', 'expired', 'error'];

export interface FeeDetails {
  total: string;
  asset: string;
  details?: { name: string; description?: string; amount: string }[];
}

/** One status change, kept so tests and the web app can show the whole path. */
export interface StatusChange {
  status: Sep31Status;
  at: number;
  message?: string;
}

/** A SEP-31 transaction as Prova holds it. Times are ms since epoch. */
export interface Transaction {
  id: string;
  /** The SEP-10 subject that created it. Only that subject can read it. */
  sub: string;
  status: Sep31Status;
  /** Why the transaction is in its status, when Prova has something to say. */
  message: string | null;
  /** Amount the sender must pay, in the Stellar asset. */
  amountIn: string;
  /** SEP-38 form of the Stellar asset, e.g. stellar:USDC:G... */
  amountInAsset: string;
  amountOut: string;
  amountOutAsset: string;
  fee: FeeDetails;
  quoteId: string | null;
  /** When the quote stops being honoured: an unpaid transaction expires then. */
  quoteExpiresAt: number | null;
  senderId: string;
  receiverId: string;
  stellarAccountId: string;
  stellarMemoType: 'id';
  stellarMemo: string;
  refundMemo: string | null;
  refundMemoType: string | null;
  /** The Stellar payment that funded it. */
  stellarTransactionId: string | null;
  /** The made-up payout reference, once delivered. */
  externalTransactionId: string | null;
  callbackUrl: string | null;
  createdAt: number;
  updatedAt: number;
  /** When the payment matched: starts the delivery clock. */
  receivedAt: number | null;
  completedAt: number | null;
  history: StatusChange[];
}

/** GET /transactions/:id's `transaction` object. */
export interface TransactionView {
  id: string;
  status: Sep31Status;
  status_eta?: number;
  status_message?: string;
  amount_in: string;
  amount_in_asset: string;
  amount_out: string;
  amount_out_asset: string;
  fee_details: FeeDetails;
  quote_id?: string;
  stellar_account_id: string;
  stellar_memo_type: 'id';
  stellar_memo: string;
  started_at: string;
  updated_at: string;
  completed_at?: string;
  stellar_transaction_id?: string;
  external_transaction_id?: string;
  refund_memo?: string;
  refund_memo_type?: string;
}

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * The transaction as SEP-31 shows it. `status_eta` counts down the seconds
 * left of the delivery while the payout is pending.
 */
export function viewTransaction(tx: Transaction, now: number, deliverySeconds: number): TransactionView {
  const view: TransactionView = {
    id: tx.id,
    status: tx.status,
    amount_in: tx.amountIn,
    amount_in_asset: tx.amountInAsset,
    amount_out: tx.amountOut,
    amount_out_asset: tx.amountOutAsset,
    fee_details: tx.fee,
    stellar_account_id: tx.stellarAccountId,
    stellar_memo_type: tx.stellarMemoType,
    stellar_memo: tx.stellarMemo,
    started_at: iso(tx.createdAt),
    updated_at: iso(tx.updatedAt),
  };
  if (tx.message) view.status_message = tx.message;
  if (tx.quoteId) view.quote_id = tx.quoteId;
  if (tx.status === 'pending_receiver' && tx.receivedAt !== null) {
    view.status_eta = Math.max(0, Math.ceil((tx.receivedAt + deliverySeconds * 1000 - now) / 1000));
  }
  if (tx.completedAt !== null) view.completed_at = iso(tx.completedAt);
  if (tx.stellarTransactionId) view.stellar_transaction_id = tx.stellarTransactionId;
  if (tx.externalTransactionId) view.external_transaction_id = tx.externalTransactionId;
  if (tx.refundMemo) view.refund_memo = tx.refundMemo;
  if (tx.refundMemoType) view.refund_memo_type = tx.refundMemoType;
  return view;
}
