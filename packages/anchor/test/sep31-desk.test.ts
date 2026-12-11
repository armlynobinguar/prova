import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { MemoryCallbackLog, type Fetch } from '../src/callbacks/send.ts';
import { verifyCallback } from '../src/callbacks/sign.ts';
import { MemoryPaymentLog, type IncomingPayment } from '../src/payments/incoming.ts';
import { Sep31Desk } from '../src/sep31/desk.ts';
import type { TransactionRequest } from '../src/sep31/request.ts';
import { defaultSep31Rules, type Sep31Rules } from '../src/sep31/rules.ts';
import { MemoryTransactionStore } from '../src/sep31/store.ts';

const USDC = 'stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const anchor = Keypair.random();
const receiving = Keypair.random().publicKey();
const request: TransactionRequest = {
  amountIn: '100',
  amountInAsset: USDC,
  amountOut: '99.5',
  amountOutAsset: USDC,
  fee: { total: '0.5', asset: USDC },
  quote: null,
  senderId: 's',
  receiverId: 'r',
  refundMemo: null,
  refundMemoType: null,
};

function setup(rules: Partial<Sep31Rules> = {}) {
  let clock = 1_700_000_000_000;
  const sent: { url: string; body: string; signature: string }[] = [];
  const fetch: Fetch = async (url, init) => {
    const headers = init.headers as Record<string, string>;
    sent.push({ url, body: String(init.body), signature: headers.signature! });
    return new Response(null, { status: 200 });
  };
  const callbacks = new MemoryCallbackLog();
  const desk = new Sep31Desk({
    store: new MemoryTransactionStore(),
    rules: defaultSep31Rules(rules),
    payments: new MemoryPaymentLog(),
    callbacks,
    receivingAccount: receiving,
    signingSecret: anchor.secret(),
    now: () => clock,
    fetch,
  });
  const pay = (memo: string, o: Partial<IncomingPayment> = {}): IncomingPayment => ({
    id: `op-${Math.random()}`,
    transactionHash: 'f00d',
    from: Keypair.random().publicKey(),
    to: receiving,
    asset: USDC,
    amount: '100.0000000',
    memoType: 'id',
    memo,
    at: clock,
    source: 'simulated',
    ...o,
  });
  return { desk, pay, sent, callbacks, advance: (s: number) => (clock += s * 1000), now: () => clock };
}

describe('Sep31Desk', () => {
  it('opens a transaction that waits for a payment to the receiving account', () => {
    const { desk } = setup();
    const tx = desk.open(request, 'G-sub');
    expect(tx.status).toBe('pending_sender');
    expect(tx.stellarAccountId).toBe(receiving);
    expect(tx.stellarMemoType).toBe('id');
    expect(desk.find(tx.id, 'G-sub')).toBe(tx);
    expect(desk.find(tx.id, 'someone-else')).toBeUndefined();
  });

  it('completes at once when paid and delivery takes no time', () => {
    const { desk, pay } = setup();
    const tx = desk.open(request, 'G-sub');
    const record = desk.receive(pay(tx.stellarMemo));
    expect(record).toMatchObject({ outcome: 'matched', transactionId: tx.id });
    expect(tx.status).toBe('completed');
    expect(tx.stellarTransactionId).toBe('f00d');
    expect(tx.externalTransactionId).toMatch(/^prova-payout-/);
    expect(tx.history.map((h) => h.status)).toEqual(['pending_sender', 'pending_receiver', 'completed']);
  });

  it('holds paid transactions in pending_receiver for the delivery time', () => {
    const { desk, pay, advance } = setup({ deliverySeconds: 60 });
    const tx = desk.open(request, 'G-sub');
    desk.receive(pay(tx.stellarMemo));
    expect(tx.status).toBe('pending_receiver');
    advance(30);
    desk.tick();
    expect(desk.view(tx).status_eta).toBe(30);
    advance(30);
    desk.tick();
    expect(tx.status).toBe('completed');
  });

  it('plays the payout outcome the rules ask for', () => {
    const { desk, pay } = setup({
      payout: { status: 'refunded', message: 'Receiver bank closed the account' },
    });
    const tx = desk.open(request, 'G-sub');
    desk.receive(pay(tx.stellarMemo));
    expect(tx.status).toBe('refunded');
    expect(desk.view(tx).status_message).toBe('Receiver bank closed the account');
  });

  it('fails a transaction paid with the wrong amount, or accepts it when the rules say so', () => {
    const strict = setup();
    const a = strict.desk.open(request, 'G-sub');
    expect(strict.desk.receive(strict.pay(a.stellarMemo, { amount: '90' }))).toMatchObject({
      outcome: 'mismatched',
    });
    expect(a.status).toBe('error');
    expect(a.message).toBe('Paid 90, but the transaction expects 100');

    const lenient = setup({ amountMismatch: 'accept' });
    const b = lenient.desk.open(request, 'G-sub');
    lenient.desk.receive(lenient.pay(b.stellarMemo, { amount: '90' }));
    expect(b.status).toBe('completed');
    expect(b.history[1]!.message).toMatch(/accepted as paid/);
  });

  it('always fails a payment in the wrong asset', () => {
    const { desk, pay } = setup({ amountMismatch: 'accept' });
    const tx = desk.open(request, 'G-sub');
    desk.receive(pay(tx.stellarMemo, { asset: 'stellar:native' }));
    expect(tx.status).toBe('error');
  });

  it('handles a payment once, and logs a second one as late', () => {
    const { desk, pay } = setup();
    const tx = desk.open(request, 'G-sub');
    const p = pay(tx.stellarMemo);
    desk.receive(p);
    expect(desk.receive(p)).toBeNull();
    expect(desk.receive(pay(tx.stellarMemo))).toMatchObject({ outcome: 'late' });
  });

  it('expires an unpaid transaction when its quote expires', () => {
    const { desk, advance } = setup();
    const tx = desk.open(request, 'G-sub');
    tx.quoteId = 'q1';
    tx.quoteExpiresAt = desk['deps'].now() + 60_000;
    advance(59);
    desk.tick();
    expect(tx.status).toBe('pending_sender');
    advance(1);
    desk.tick();
    expect(tx.status).toBe('expired');
    expect(tx.message).toMatch(/quote q1 expired/);
  });

  it('POSTs a signed callback for the current status and every change', async () => {
    const { desk, pay, sent, callbacks, now } = setup();
    const tx = desk.open(request, 'G-sub');
    desk.setCallback(tx, 'https://wallet.example/cb');
    desk.receive(pay(tx.stellarMemo));
    await desk.flush();

    const statuses = sent.map(
      (s) => (JSON.parse(s.body) as { transaction: { status: string } }).transaction.status,
    );
    expect(statuses).toEqual(['pending_sender', 'pending_receiver', 'completed']);
    for (const s of sent) {
      expect(
        verifyCallback(s.signature, anchor.publicKey(), s.url, s.body, Math.floor(now() / 1000)).ok,
      ).toBe(true);
    }
    expect(callbacks.list().map((c) => c.event)).toEqual(['completed', 'pending_receiver', 'pending_sender']);
  });
});

/** How many times each status was announced. */
const tally = (events: string[]) =>
  events.reduce<Record<string, number>>((t, e) => ({ ...t, [e]: (t[e] ?? 0) + 1 }), {});

describe('Sep31Desk duplicate callbacks', () => {
  it('sends every status change as many times as the rules say, same body each time', async () => {
    const { desk, pay, sent } = setup({ callbackCopies: 2 });
    const tx = desk.open(request, 'acct');
    desk.setCallback(tx, 'https://wallet.test/cb');
    desk.receive(pay(tx.stellarMemo));
    await desk.flush();
    const status = (s: { body: string }) =>
      (JSON.parse(s.body) as { transaction: { status: string } }).transaction.status;
    expect(tally(sent.map(status))).toEqual({ pending_sender: 2, pending_receiver: 2, completed: 2 });
    const completed = sent.filter((s) => status(s) === 'completed');
    expect(completed[0]!.body).toBe(completed[1]!.body);
  });

  it('logs each copy with the status it announced', async () => {
    const { desk, pay, callbacks } = setup({ callbackCopies: 3 });
    const tx = desk.open(request, 'acct');
    desk.setCallback(tx, 'https://wallet.test/cb');
    desk.receive(pay(tx.stellarMemo));
    await desk.flush();
    expect(tally(callbacks.list().map((c) => c.event))).toEqual({
      pending_sender: 3,
      pending_receiver: 3,
      completed: 3,
    });
  });

  it('sends once by default', async () => {
    const { desk, sent } = setup();
    const tx = desk.open(request, 'acct');
    desk.setCallback(tx, 'https://wallet.test/cb');
    await desk.flush();
    expect(sent).toHaveLength(1);
  });
});

describe('Sep31Desk status listeners', () => {
  it('hears every change with the status it came from, until it unsubscribes', () => {
    const { desk, pay } = setup();
    const heard: string[] = [];
    const stop = desk.onStatus((tx, from) => heard.push(`${from}>${tx.status}`));
    const tx = desk.open(request, 'acct');
    desk.receive(pay(tx.stellarMemo));
    expect(heard).toEqual(['pending_sender>pending_receiver', 'pending_receiver>completed']);
    stop();
    const other = desk.open(request, 'acct');
    desk.receive(pay(other.stellarMemo));
    expect(heard).toHaveLength(2);
  });
});
