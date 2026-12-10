/** A payment into the receiving account, from Horizon or simulated through /_prova/payments. */
export interface IncomingPayment {
  /** Horizon's operation id (paging token), or a made-up one for simulated payments. */
  id: string;
  transactionHash: string;
  from: string;
  to: string;
  /** SEP-38 form: stellar:CODE:ISSUER or stellar:native. */
  asset: string;
  /** Decimal string, as Horizon gives it. */
  amount: string;
  memoType: 'none' | 'id' | 'text' | 'hash' | 'return';
  memo: string | null;
  /** When it landed on the ledger, in ms. */
  at: number;
  /** Where it came from: Horizon or a test calling /_prova/payments. */
  source: 'horizon' | 'simulated';
}

/** What Prova made of a payment. Kept so the web app can show unmatched payments too. */
export interface PaymentRecord {
  payment: IncomingPayment;
  outcome: 'matched' | 'mismatched' | 'unmatched' | 'late';
  transactionId: string | null;
  reason: string;
}

export interface PaymentLog {
  add(record: PaymentRecord): void;
  /** Whether this payment was already handled, so a Horizon replay never pays twice. */
  has(paymentId: string): boolean;
  /** Newest first. */
  list(limit?: number): PaymentRecord[];
  clear(): void;
}

export class MemoryPaymentLog implements PaymentLog {
  private records: PaymentRecord[] = [];
  private seen = new Set<string>();

  add(record: PaymentRecord): void {
    this.records.push(record);
    this.seen.add(record.payment.id);
  }

  has(paymentId: string): boolean {
    return this.seen.has(paymentId);
  }

  list(limit = 100): PaymentRecord[] {
    return this.records.slice(-limit).reverse();
  }

  clear(): void {
    this.records = [];
    this.seen.clear();
  }
}
