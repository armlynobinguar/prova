import { parseSubject } from '../auth/subject.ts';
import { sendCallback, type CallbackLog, type Fetch } from '../callbacks/send.ts';
import type { IncomingPayment, PaymentLog, PaymentRecord } from '../payments/incoming.ts';
import { matchByMemo, type Payable } from '../payments/match.ts';
import { randomHex, uuid } from '../random.ts';
import { newIdMemo } from '../sep31/memo.ts';
import type { CustomerStore } from '../sep12/store.ts';
import { formatDecimal, parseDecimal } from '../sep38/decimal.ts';
import { isFinalTransfer, moveTransfer } from './flow.ts';
import type { TransferRules } from './rules.ts';
import type { TransferStore } from './store.ts';
import {
  viewTransfer,
  type Transfer,
  type TransferKind,
  type TransferSep,
  type TransferStatus,
  type TransferView,
} from './transaction.ts';

/** The fiat side of every transfer: Prova deposits and pays out US dollars. */
export const TRANSFER_FIAT = 'iso4217:USD';

export interface TransferAsset {
  code: string;
  issuer: string;
  /** SEP-38 form: stellar:CODE:ISSUER. */
  id: string;
}

export interface TransferDeskDeps {
  store: TransferStore;
  rules: TransferRules;
  payments: PaymentLog;
  callbacks: CallbackLog;
  customers: CustomerStore;
  /** Where users pay withdrawals: the same account SEP-31 senders pay. */
  receivingAccount: string;
  signingSecret: string;
  publicUrl: string;
  asset: TransferAsset;
  now: () => number;
  fetch?: Fetch;
  /** Memos taken elsewhere (SEP-31), so a withdrawal never shares one. */
  memoTaken?: (memo: string) => boolean;
}

export interface OpenRequest {
  sep: TransferSep;
  kind: TransferKind;
  sub: string;
  account: string;
  amount: string | null;
  memo: string | null;
  memoType: string | null;
  fundingMethod: string | null;
  callbackUrl: string | null;
  quoteId: string | null;
}

export interface TransferFilter {
  assetCode: string;
  kind?: TransferKind;
  /** Only transfers started at or after this time (ms). */
  noOlderThan?: number;
  limit?: number;
  /** Only transfers older than this one, for paging. */
  pagingId?: string;
}

/** Bank details a SEP-6 deposit is sent to, keyed by SEP-9 organization fields. */
const DEPOSIT_INSTRUCTIONS = {
  'organization.bank_number': { value: '121122676', description: 'US bank routing number' },
  'organization.bank_account_number': { value: '13719713158835300', description: 'US bank account number' },
};

/**
 * The anchor's side of SEP-24 and SEP-6: opens deposits and withdrawals,
 * takes withdrawal payments, runs the clocks that move them on and tells the
 * wallet about each change. Status changes happen in `receive`, `tick` and
 * the interactive page only, so a test drives a transfer by moving the clock.
 */
export class TransferDesk {
  private inFlight = new Set<Promise<unknown>>();

  constructor(private readonly deps: TransferDeskDeps) {}

  get rules(): TransferRules {
    return this.deps.rules;
  }

  get asset(): TransferAsset {
    return this.deps.asset;
  }

  /** Why an amount can't be used, or null when it can. */
  amountProblem(amount: string): string | null {
    const { minAmount, maxAmount } = this.deps.rules;
    const value = parseDecimal(amount, 7);
    if (value === null || value === 0n) return 'amount must be a positive number with at most 7 decimals';
    if (value < parseDecimal(minAmount)! || value > parseDecimal(maxAmount)!)
      return `amount must be between ${minAmount} and ${maxAmount}`;
    return null;
  }

  /** Why this asset can't move this way, or null when it can. */
  assetProblem(code: string | undefined, kind: TransferKind): string | null {
    if (!code) return 'asset_code is required';
    if (code !== this.deps.asset.code)
      return `asset_code ${code} is not supported: Prova moves ${this.deps.asset.code}`;
    const disabled = kind === 'deposit' ? this.deps.rules.depositDisabled : this.deps.rules.withdrawDisabled;
    if (disabled.includes(code))
      return `${code} ${kind === 'deposit' ? 'deposits' : 'withdrawals'} are disabled`;
    return null;
  }

  /**
   * Opens a transfer. A SEP-24 one starts incomplete, with a token for its
   * interactive page; a SEP-6 one waits for the user's funds at once.
   */
  open(req: OpenRequest): Transfer {
    const at = this.deps.now();
    const interactive = req.sep === 'SEP-24';
    const tx: Transfer = {
      id: uuid(),
      sep: req.sep,
      kind: req.kind,
      sub: req.sub,
      account: req.account,
      status: interactive ? 'incomplete' : 'pending_user_transfer_start',
      statusAt: at,
      message: null,
      assetCode: this.deps.asset.code,
      asset: this.deps.asset.id,
      amountIn: null,
      amountOut: null,
      amountFee: null,
      depositMemo: req.kind === 'deposit' ? req.memo : null,
      depositMemoType: req.kind === 'deposit' && req.memo ? (req.memoType ?? 'id') : null,
      withdrawAnchorAccount: null,
      withdrawMemo: null,
      withdrawMemoType: null,
      fundingMethod: req.fundingMethod,
      instructions: null,
      interactiveToken: interactive ? randomHex(16) : null,
      interactiveExpiresAt: interactive ? at + this.deps.rules.interactiveTtlSeconds * 1000 : null,
      answers: {},
      requiredInfo: [],
      requiredInfoMessage: null,
      stellarTransactionId: null,
      externalTransactionId: null,
      refunds: null,
      callbackUrl: req.callbackUrl,
      quoteId: req.quoteId,
      createdAt: at,
      updatedAt: at,
      completedAt: null,
      history: [{ status: interactive ? 'incomplete' : 'pending_user_transfer_start', at }],
    };
    if (req.amount !== null) this.setAmount(tx, req.amount);
    if (!interactive) this.prepare(tx);
    this.deps.store.save(tx);
    return tx;
  }

  /** The page a SEP-24 transaction is finished on. */
  interactiveUrl(tx: Transfer): string {
    return `${this.deps.publicUrl}/sep24/interactive?token=${tx.interactiveToken}&transaction_id=${tx.id}`;
  }

  /** Any transfer by id, for pages that carry no token. */
  byId(id: string): Transfer | undefined {
    return this.deps.store.get(id);
  }

  /** The transaction an interactive token opens, whatever its state. */
  byToken(token: string): Transfer | undefined {
    return token ? this.deps.store.findByToken(token) : undefined;
  }

  /** Whether the token can still open the page. */
  tokenLive(tx: Transfer): boolean {
    return tx.interactiveExpiresAt !== null && this.deps.now() < tx.interactiveExpiresAt;
  }

  /** The SEP-24 page is done: the transfer now waits for the user's funds. */
  finishPage(tx: Transfer, amount: string): void {
    this.setAmount(tx, amount);
    tx.interactiveToken = null;
    this.prepare(tx);
    this.move(tx, 'pending_user_transfer_start');
    this.tick();
  }

  /** The transfer if `sub` may see it: only the subject that started it can. */
  find(id: string, sub: string, sep: TransferSep): Transfer | undefined {
    const tx = this.deps.store.get(id);
    return tx && tx.sub === sub && tx.sep === sep ? tx : undefined;
  }

  /** The first of `sub`'s transfers that matches a lookup by stellar or external transaction id. */
  findBy(
    query: { stellarTransactionId?: string; externalTransactionId?: string },
    sub: string,
    sep: TransferSep,
  ): Transfer | undefined {
    return this.deps.store
      .list()
      .find(
        (tx) =>
          tx.sub === sub &&
          tx.sep === sep &&
          ((query.stellarTransactionId !== undefined &&
            tx.stellarTransactionId === query.stellarTransactionId) ||
            (query.externalTransactionId !== undefined &&
              tx.externalTransactionId === query.externalTransactionId)),
      );
  }

  /** `sub`'s transfers, newest first, as GET /transactions lists them. */
  list(sub: string, sep: TransferSep, f: TransferFilter): Transfer[] {
    let all = this.deps.store
      .list()
      .filter(
        (tx) =>
          tx.sub === sub &&
          tx.sep === sep &&
          tx.assetCode === f.assetCode &&
          (f.kind === undefined || tx.kind === f.kind) &&
          (f.noOlderThan === undefined || tx.createdAt >= f.noOlderThan),
      )
      .reverse();
    if (f.pagingId !== undefined) {
      const at = all.findIndex((tx) => tx.id === f.pagingId);
      all = at === -1 ? [] : all.slice(at + 1);
    }
    return f.limit !== undefined ? all.slice(0, f.limit) : all;
  }

  view(tx: Transfer): TransferView {
    const at = this.deps.now();
    const { processingSeconds, outcome } = this.deps.rules;
    const eta =
      tx.status === 'pending_anchor' && (processingSeconds > 0 || outcome.status === 'stuck')
        ? Math.max(0, Math.ceil((tx.statusAt + processingSeconds * 1000 - at) / 1000))
        : null;
    return viewTransfer(tx, { publicUrl: this.deps.publicUrl, fiatAsset: TRANSFER_FIAT, etaSeconds: eta });
  }

  /** Every SEP-9 field the subject has given through SEP-12, whatever the customer type. */
  providedFields(sub: string): Set<string> {
    const subject = parseSubject(sub);
    const fields = new Set<string>();
    if (!subject) return fields;
    for (const c of this.deps.customers.list()) {
      if (c.account !== subject.account || c.memo !== subject.memo) continue;
      for (const name of Object.keys(c.fields)) if (!(name in c.rejected)) fields.add(name);
    }
    return fields;
  }

  /** Sets where status changes are POSTed. */
  setCallback(tx: Transfer, url: string): void {
    tx.callbackUrl = url;
  }

  /**
   * Takes a payment if its memo belongs to a withdrawal. Returns null for any
   * other payment, which the SEP-31 desk then handles. A payment seen before
   * is ignored.
   */
  receive(p: IncomingPayment): PaymentRecord | null {
    const { payments, store, receivingAccount, rules } = this.deps;
    if (p.memoType !== 'id' || p.memo === null) return null;
    const owner = store.findByMemo(p.memo);
    if (!owner || payments.has(p.id)) return null;
    this.tick();
    // A SEP-6 withdrawal opened without an amount takes whatever arrives, within the limits.
    if (
      owner.amountIn === null &&
      owner.status === 'pending_user_transfer_start' &&
      !this.amountProblem(p.amount)
    )
      this.setAmount(owner, p.amount);
    const payable: Payable<Transfer> = {
      findByMemo: (memo) => store.findByMemo(memo),
      describe: (tx) => ({ id: tx.id, status: tx.status }),
      waiting: (tx) => tx.status === 'pending_user_transfer_start',
      expects: (tx) => ({ asset: tx.asset, amount: tx.amountIn ?? '0' }),
    };
    const match = matchByMemo(payable, receivingAccount, p, 'withdrawals');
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
      if (match.kind === 'mismatched') this.setAmount(tx, p.amount);
      tx.stellarTransactionId = p.transactionHash;
      this.move(tx, 'pending_anchor', note);
      record = {
        payment: p,
        outcome: match.kind === 'matched' ? 'matched' : 'mismatched',
        transactionId: tx.id,
        reason: note ?? `Paid ${p.amount} with memo ${p.memo} for withdrawal ${tx.id}`,
      };
    }
    payments.add(record);
    this.tick();
    return record;
  }

  /** Moves every transfer whose time has come, as far as it can go now. */
  tick(): void {
    for (const tx of this.deps.store.list()) {
      for (let i = 0; i < 6 && !isFinalTransfer(tx.status); i++) if (!this.step(tx)) break;
    }
  }

  /** Waits for callbacks still being sent. */
  async flush(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.all([...this.inFlight]);
  }

  /** One move for a transfer whose time has come. Returns whether it moved. */
  private step(tx: Transfer): boolean {
    const { rules, now } = this.deps;
    const age = now() - tx.statusAt;
    const after = (seconds: number) => age >= seconds * 1000;
    switch (tx.status) {
      case 'incomplete':
        if (!after(rules.incompleteTtlSeconds)) return false;
        return this.move(tx, 'expired', 'The user never finished the interactive flow');
      case 'pending_user_transfer_start':
        if (tx.kind === 'deposit' && after(rules.fiatArrivalSeconds)) {
          if (tx.amountIn === null) this.setAmount(tx, this.defaultDeposit());
          tx.externalTransactionId = `prova-fiat-${tx.id.slice(0, 8)}`;
          return this.move(tx, 'pending_anchor');
        }
        if (rules.userTransferTtlSeconds > 0 && after(rules.userTransferTtlSeconds)) {
          const why =
            tx.kind === 'deposit' ? 'No deposit arrived in time' : 'No withdrawal payment arrived in time';
          return this.move(tx, 'expired', why);
        }
        return false;
      case 'pending_anchor': {
        const missing = this.missingInfo(tx);
        if (missing.length > 0) {
          tx.requiredInfo = missing;
          tx.requiredInfoMessage = `The anchor needs ${missing.join(', ')} before it can go on: send them through SEP-12`;
          return this.move(tx, 'pending_customer_info_update', tx.requiredInfoMessage);
        }
        if (!after(rules.processingSeconds)) return false;
        return this.settle(tx);
      }
      case 'pending_customer_info_update':
        if (this.missingInfo(tx).length > 0) return false;
        tx.requiredInfo = [];
        tx.requiredInfoMessage = null;
        return this.move(tx, 'pending_anchor');
      case 'pending_stellar':
        tx.stellarTransactionId ??= randomHex(32);
        return this.move(tx, 'completed');
      default:
        return false;
    }
  }

  private settle(tx: Transfer): boolean {
    const outcome = this.deps.rules.outcome;
    if (outcome.status === 'stuck') return false;
    if (outcome.status === 'completed') {
      if (tx.kind === 'deposit') return this.move(tx, 'pending_stellar');
      tx.externalTransactionId = `prova-payout-${tx.id.slice(0, 8)}`;
      return this.move(tx, 'completed');
    }
    if (outcome.status === 'refunded') {
      const amount = tx.amountIn ?? '0';
      tx.refunds = {
        amountRefunded: amount,
        amountFee: '0',
        payments: [
          tx.kind === 'deposit'
            ? { id: `prova-refund-${tx.id.slice(0, 8)}`, idType: 'external', amount, fee: '0' }
            : { id: randomHex(32), idType: 'stellar', amount, fee: '0' },
        ],
      };
    }
    return this.move(tx, outcome.status, outcome.message);
  }

  /** SEP-6 only: the fields the rules ask for mid-flow that the subject hasn't given. */
  private missingInfo(tx: Transfer): string[] {
    if (tx.sep !== 'SEP-6' || this.deps.rules.infoUpdateFields.length === 0) return [];
    const given = this.providedFields(tx.sub);
    return this.deps.rules.infoUpdateFields.filter((f) => !given.has(f));
  }

  /** The amount a SEP-6 deposit opened without one is taken to be: 100, within the limits. */
  private defaultDeposit(): string {
    const { minAmount, maxAmount } = this.deps.rules;
    const want = parseDecimal('100')!;
    const min = parseDecimal(minAmount)!;
    const max = parseDecimal(maxAmount)!;
    return formatDecimal(want < min ? min : want > max ? max : want, 7);
  }

  private setAmount(tx: Transfer, amount: string): void {
    const value = parseDecimal(amount, 7) ?? 0n;
    const fee = parseDecimal(this.deps.rules.feeFixed) ?? 0n;
    tx.amountIn = formatDecimal(value, 7);
    tx.amountFee = formatDecimal(fee > value ? value : fee, 7);
    tx.amountOut = formatDecimal(fee > value ? 0n : value - fee, 7);
  }

  /** What a transfer needs before it can wait for funds: a memo to pay a withdrawal with, or bank details. */
  private prepare(tx: Transfer): void {
    if (tx.kind === 'withdrawal') {
      tx.withdrawAnchorAccount = this.deps.receivingAccount;
      tx.withdrawMemoType = 'id';
      tx.withdrawMemo = newIdMemo(
        (m) => this.deps.store.findByMemo(m) !== undefined || (this.deps.memoTaken?.(m) ?? false),
      );
    } else if (tx.sep === 'SEP-6') {
      tx.instructions = structuredClone(DEPOSIT_INSTRUCTIONS);
    }
  }

  private move(tx: Transfer, to: TransferStatus, message?: string): boolean {
    if (!moveTransfer(tx, to, this.deps.now(), message)) return false;
    this.notify(tx);
    return true;
  }

  private notify(tx: Transfer): void {
    const url = tx.callbackUrl;
    if (!url) return;
    const body = JSON.stringify({ transaction: this.view(tx) });
    const copies = Math.max(1, Math.floor(this.deps.rules.callbackCopies));
    const send = () =>
      sendCallback({
        url,
        body,
        secret: this.deps.signingSecret,
        sep: tx.sep,
        subject: tx.id,
        event: tx.status,
        log: this.deps.callbacks,
        now: this.deps.now,
        ...(this.deps.fetch ? { fetch: this.deps.fetch } : {}),
      });
    let chain: Promise<unknown> = send();
    for (let i = 1; i < copies; i++) chain = chain.then(send);
    this.inFlight.add(chain);
    void chain.finally(() => this.inFlight.delete(chain));
  }
}
