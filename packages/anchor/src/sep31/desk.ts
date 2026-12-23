import { uuid } from '../random.ts';
import { sendCallback, type CallbackLog, type Fetch } from '../callbacks/send.ts';
import type { IncomingPayment, PaymentLog, PaymentRecord } from '../payments/incoming.ts';
import { matchPayment } from '../payments/match.ts';
import { isFinal, moveTo } from './flow.ts';
import { newIdMemo } from './memo.ts';
import type { TransactionRequest } from './request.ts';
import type { Sep31Rules } from './rules.ts';
import type { TransactionStore } from './store.ts';
import { viewTransaction, type Sep31Status, type Transaction, type TransactionView } from './transaction.ts';

export interface DeskDeps {
  store: TransactionStore;
  rules: Sep31Rules;
  payments: PaymentLog;
  callbacks: CallbackLog;
  receivingAccount: string;
  /** Signs callbacks. */
  signingSecret: string;
  now: () => number;
  fetch?: Fetch;
}

/**
 * The receiving side of SEP-31: opens transactions, takes payments, runs the
 * payout clock and tells the sender about every status change. Status changes
 * happen in `receive` and `tick` only, so a test drives the whole flow by
 * moving the clock and calling `tick`.
 */
export type StatusListener = (tx: Transaction, from: Sep31Status) => void;

export class Sep31Desk {
  private inFlight = new Set<Promise<unknown>>();
  private listeners = new Set<StatusListener>();
  private claimants: ((p: IncomingPayment) => PaymentRecord | null)[] = [];
  private otherMemos: ((memo: string) => boolean)[] = [];

  constructor(private readonly deps: DeskDeps) {}

  get rules(): Sep31Rules {
    return this.deps.rules;
  }

  /**
   * Lets another desk take payments first: SEP-24 and SEP-6 withdrawals are
   * paid into the same account, told apart by their memo. `taken` says which
   * memos that desk has handed out, so a SEP-31 memo never repeats one.
   */
  shareAccount(claim: (p: IncomingPayment) => PaymentRecord | null, taken: (memo: string) => boolean): void {
    this.claimants.push(claim);
    this.otherMemos.push(taken);
  }

  /** Opens a transaction for a checked request. It waits in pending_sender for the payment. */
  open(req: TransactionRequest, sub: string): Transaction {
    const { store, now } = this.deps;
    const at = now();
    const tx: Transaction = {
      id: uuid(),
      sub,
      status: 'pending_sender',
      message: null,
      amountIn: req.amountIn,
      amountInAsset: req.amountInAsset,
      amountOut: req.amountOut,
      amountOutAsset: req.amountOutAsset,
      fee: req.fee,
      quoteId: req.quote?.body.id ?? null,
      quoteExpiresAt: req.quote?.expiresAt ?? null,
      senderId: req.senderId,
      receiverId: req.receiverId,
      stellarAccountId: this.deps.receivingAccount,
      stellarMemoType: 'id',
      stellarMemo: newIdMemo((m) => store.findByMemo(m) !== undefined || this.otherMemos.some((t) => t(m))),
      refundMemo: req.refundMemo,
      refundMemoType: req.refundMemoType,
      stellarTransactionId: null,
      externalTransactionId: null,
      callbackUrl: null,
      createdAt: at,
      updatedAt: at,
      receivedAt: null,
      completedAt: null,
      history: [{ status: 'pending_sender', at }],
    };
    store.save(tx);
    return tx;
  }

  /** The transaction if `sub` may see it: only its creator can. */
  find(id: string, sub: string): Transaction | undefined {
    const tx = this.deps.store.get(id);
    return tx && tx.sub === sub ? tx : undefined;
  }

  view(tx: Transaction): TransactionView {
    return viewTransaction(tx, this.deps.now(), this.deps.rules.deliverySeconds);
  }

  /** Sets where status changes are POSTed, and sends the current status straight away. */
  setCallback(tx: Transaction, url: string): void {
    tx.callbackUrl = url;
    this.notify(tx);
  }

  /** Handles one incoming payment. A payment already seen is ignored and returns null. */
  receive(p: IncomingPayment): PaymentRecord | null {
    const { payments, store, receivingAccount, rules } = this.deps;
    if (payments.has(p.id)) return null;
    for (const claim of this.claimants) {
      const claimed = claim(p);
      if (claimed) return claimed;
    }
    this.tick();
    const match = matchPayment(store, receivingAccount, p);
    let record: PaymentRecord;
    if (match.kind === 'unmatched') {
      record = { payment: p, outcome: 'unmatched', transactionId: null, reason: match.reason };
    } else if (match.kind === 'late') {
      record = { payment: p, outcome: 'late', transactionId: match.tx.id, reason: match.reason };
    } else if (
      match.kind === 'mismatched' &&
      (match.problem === 'asset' || rules.amountMismatch === 'error')
    ) {
      match.tx.stellarTransactionId = p.transactionHash;
      this.move(match.tx, 'error', match.reason);
      record = { payment: p, outcome: 'mismatched', transactionId: match.tx.id, reason: match.reason };
    } else {
      const tx = match.tx;
      const note = match.kind === 'mismatched' ? `${match.reason}: accepted as paid` : undefined;
      tx.stellarTransactionId = p.transactionHash;
      tx.receivedAt = this.deps.now();
      this.move(tx, 'pending_receiver', note);
      record = {
        payment: p,
        outcome: match.kind === 'matched' ? 'matched' : 'mismatched',
        transactionId: tx.id,
        reason: note ?? `Paid ${p.amount} with memo ${p.memo}`,
      };
    }
    payments.add(record);
    this.tick();
    return record;
  }

  /**
   * Moves every transaction whose time has come: unpaid ones past their quote
   * expire, paid ones past the delivery time get their payout outcome.
   */
  tick(): void {
    const at = this.deps.now();
    const { rules } = this.deps;
    for (const tx of this.deps.store.list()) {
      if (isFinal(tx.status)) continue;
      if (tx.status === 'pending_sender' && tx.quoteExpiresAt !== null && at >= tx.quoteExpiresAt) {
        this.move(tx, 'expired', `No payment arrived before quote ${tx.quoteId} expired`);
      } else if (
        tx.status === 'pending_receiver' &&
        tx.receivedAt !== null &&
        at >= tx.receivedAt + rules.deliverySeconds * 1000
      ) {
        const outcome = rules.payout;
        if (outcome.status === 'completed') {
          tx.externalTransactionId = `prova-payout-${tx.id.slice(0, 8)}`;
          this.move(tx, 'completed');
        } else {
          this.move(tx, outcome.status, outcome.message);
        }
      }
    }
  }

  /** Calls `listener` after every status change, e.g. for a scenario step. Returns an unsubscribe. */
  onStatus(listener: StatusListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Waits for callbacks still being sent. Tests call it before reading the callback log. */
  async flush(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.all([...this.inFlight]);
  }

  private move(tx: Transaction, to: Sep31Status, message?: string): void {
    const from = tx.status;
    if (!moveTo(tx, to, this.deps.now(), message)) return;
    this.notify(tx);
    for (const listener of this.listeners) listener(tx, from);
  }

  private notify(tx: Transaction): void {
    const url = tx.callbackUrl;
    if (!url) return;
    // Taken now: by the time a copy goes out, the transaction may have moved on.
    const body = JSON.stringify({ transaction: this.view(tx) });
    const event = tx.status;
    // The same body each time, as a retrying anchor sends it; copies go one after another.
    const copies = Math.max(1, Math.floor(this.deps.rules.callbackCopies));
    let chain: Promise<unknown> = this.send(tx.id, url, event, body);
    for (let i = 1; i < copies; i++) chain = chain.then(() => this.send(tx.id, url, event, body));
    this.inFlight.add(chain);
    void chain.finally(() => this.inFlight.delete(chain));
  }

  private send(subject: string, url: string, event: string, body: string) {
    return sendCallback({
      url,
      body,
      secret: this.deps.signingSecret,
      sep: 'SEP-31',
      subject,
      event,
      log: this.deps.callbacks,
      now: this.deps.now,
      ...(this.deps.fetch ? { fetch: this.deps.fetch } : {}),
    });
  }
}
