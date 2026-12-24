import type { AppUnderTest, RunContext } from '../types.ts';
import { authed, discover, login, Stop, type Session } from './client.ts';
import { journeyFor, transfer, type TransferOptions } from './transfers.ts';

/**
 * Prova's demo app: a small remittance client that sends 100 USDC to be paid
 * out in pesos. It handles almost every scenario well, and has two flaws on
 * purpose so a run shows what a refusal looks like:
 *
 * - it gives up when its token expires instead of logging in again, and
 * - it acts on every callback it receives, so a duplicate makes it act twice.
 *
 * Turn either off with `demoApp({ reauthenticate: true, dedupeCallbacks: true })`.
 *
 * It also deposits and withdraws through SEP-24 and SEP-6, for the transfer
 * scenarios, with two more flaws there: it doesn't ask for a new interactive
 * URL when one has expired, and it doesn't answer pending_customer_info_update.
 * `restartExpiredUrl` and `answerInfoUpdates` turn those off.
 */
export interface DemoOptions extends TransferOptions {
  /** Log in again when the anchor answers 401. Off by default: the first flaw. */
  reauthenticate?: boolean;
  /** Act on each status once, whether it came by callback or poll. Off by default: the second flaw. */
  dedupeCallbacks?: boolean;
}

const SENDER = {
  type: 'sep31-sender',
  first_name: 'Ana',
  last_name: 'Cruz',
  email_address: 'ana.cruz@example.com',
};
const RECEIVER = {
  type: 'sep31-receiver',
  first_name: 'Ben',
  last_name: 'Reyes',
  bank_account_number: '0012345678',
  bank_number: '010',
};
/** Made-up answers for fields an anchor may ask for later. */
const EXTRA: Record<string, string> = {
  birth_date: '1990-01-01',
  address: '1 Rizal Ave, Manila',
  id_number: 'P1234567',
};

const AMOUNT = '100';
const FINAL = new Set(['completed', 'refunded', 'error', 'expired']);

interface RunState {
  seen: Set<string>;
  dedupe: boolean;
}

export function demoApp(o: DemoOptions = {}): AppUnderTest {
  const runs = new WeakMap<RunContext, RunState>();

  /** Acts on a status: here, that means showing it to the user once (or every time, with the flaw). */
  const act = (ctx: RunContext, status: string, fromCallback: boolean) => {
    const state = runs.get(ctx);
    if (!state) return;
    if (state.seen.has(status) && (state.dedupe || !fromCallback)) return;
    state.seen.add(status);
    ctx.note('status', status);
  };

  return {
    name: 'Prova demo remittance app',

    async run(ctx) {
      runs.set(ctx, { seen: new Set(), dedupe: o.dedupeCallbacks ?? false });
      try {
        const journey = journeyFor(ctx.scenario.id);
        if (journey)
          await transfer(ctx, journey, { ...o, reauthenticate: o.reauthenticate ?? false }, (status) =>
            act(ctx, status, false),
          );
        else await send(ctx, o, (status) => act(ctx, status, false));
      } catch (e) {
        if (!(e instanceof Stop)) throw e;
      }
    },

    onCallback(body, ctx) {
      const status = (body as { transaction?: { status?: string } }).transaction?.status;
      if (status) act(ctx, status, true);
      return 200;
    },
  };
}

/** The whole transfer: log in, register both people, quote, open, pay, watch. */
async function send(ctx: RunContext, o: DemoOptions, onStatus: (status: string) => void): Promise<void> {
  const info = await discover(ctx);
  const s: Session = { info, token: await login(ctx, info), reauthenticate: o.reauthenticate ?? false };

  const sender = await register(ctx, s, SENDER);
  const receiver = await register(ctx, s, RECEIVER);
  if (!sender || !receiver) return;

  const usdc = await usdcAsset(ctx, info);
  let quote = await getQuote(ctx, s, usdc);
  if (!quote) return;

  // A quote that has run out by now would be refused: get a fresh one first.
  if (Date.parse(quote.expires_at) <= ctx.now() + 1_000) {
    quote = await getQuote(ctx, s, usdc);
    if (!quote) return;
  }

  const tx = await openTransfer(ctx, s, {
    amount: AMOUNT,
    asset_code: 'USDC',
    sender_id: sender,
    receiver_id: receiver,
    quote_id: quote.id,
    destination_asset: quote.buy_asset,
  });
  if (!tx) return;

  await authed(ctx, s, 'PUT', `${info.payments}/transactions/${tx.id}/callback`, { url: ctx.callbackUrl });
  await ctx.pay({
    to: tx.stellar_account_id,
    amount: tx.amount_in ?? AMOUNT,
    memo: tx.stellar_memo,
    memoType: tx.stellar_memo_type,
  });
  await watch(ctx, s, tx.id, onStatus);
}

/** SEP-12: registers a person and answers whatever the anchor still needs until it decides. */
async function register(ctx: RunContext, s: Session, person: Record<string, string>): Promise<string | null> {
  let fields: Record<string, string> = { ...person };
  for (let attempt = 0; attempt < 6; attempt++) {
    const put = await authed(ctx, s, 'PUT', `${s.info.kyc}/customer`, fields);
    const { id } = (await put.json()) as { id?: string };
    if (!put.ok || !id) throw new Error(`SEP-12 refused ${person.first_name}: ${put.status}`);
    const get = await authed(ctx, s, 'GET', `${s.info.kyc}/customer?id=${id}&type=${person.type}`);
    const c = (await get.json()) as {
      status?: string;
      message?: string;
      fields?: Record<string, { optional?: boolean }>;
    };
    if (c.status === 'ACCEPTED') return id;
    if (c.status === 'REJECTED') {
      ctx.note(
        'told-user',
        `${person.first_name} can’t send or receive with this anchor: ${c.message ?? 'rejected'}.`,
      );
      return null;
    }
    if (c.status === 'NEEDS_INFO') {
      const missing = Object.entries(c.fields ?? {})
        .filter(([, f]) => !f.optional)
        .map(([name]) => name);
      fields = { ...fields, id, ...Object.fromEntries(missing.map((f) => [f, EXTRA[f] ?? 'n/a'])) };
      continue;
    }
    await ctx.sleep(2_000); // PROCESSING: ask again shortly.
  }
  ctx.note('gave-up', `${person.first_name}’s KYC is taking too long. Try again later.`);
  return null;
}

async function usdcAsset(ctx: RunContext, info: Session['info']): Promise<string> {
  const res = await ctx.fetch(`${info.quotes}/info`);
  const { assets } = (await res.json()) as { assets: { asset: string }[] };
  const usdc = assets.find((a) => a.asset.startsWith('stellar:USDC:'));
  if (!usdc) throw new Error('The anchor trades no USDC');
  return usdc.asset;
}

interface Quote {
  id: string;
  expires_at: string;
  buy_asset: string;
}

/** SEP-38: a firm quote from USDC to pesos. A pair without a price is shown as unavailable. */
async function getQuote(ctx: RunContext, s: Session, usdc: string): Promise<Quote | null> {
  const res = await authed(ctx, s, 'POST', `${s.info.quotes}/quote`, {
    context: 'sep31',
    sell_asset: usdc,
    buy_asset: 'iso4217:PHP',
    sell_amount: AMOUNT,
    buy_delivery_method: 'bank_account',
  });
  const body = (await res.json()) as Quote & { error?: string };
  if (res.status >= 400 && res.status < 500) {
    ctx.note('told-user', `USDC to PHP is unavailable right now: ${body.error ?? res.status}.`);
    return null;
  }
  if (!res.ok) throw new Error(`Quote failed: ${res.status}`);
  return body;
}

interface OpenTransaction {
  id: string;
  stellar_account_id: string;
  stellar_memo: string;
  stellar_memo_type: string;
  amount_in?: string;
}

/** SEP-31: opens the transaction, backing off 1, 2, 4… s while the anchor answers 5xx. */
async function openTransfer(
  ctx: RunContext,
  s: Session,
  body: Record<string, string>,
): Promise<OpenTransaction | null> {
  let wait = 1_000;
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await authed(ctx, s, 'POST', `${s.info.payments}/transactions`, body);
    if (res.status >= 500) {
      await ctx.sleep(wait);
      wait *= 2;
      continue;
    }
    const tx = (await res.json()) as OpenTransaction & { error?: string };
    if (!res.ok) {
      ctx.note('told-user', `The anchor refused the transfer: ${tx.error ?? res.status}.`);
      return null;
    }
    return tx;
  }
  ctx.note('gave-up', 'The anchor is down. Try again later.');
  return null;
}

/** Polls the transaction until it is final, acting on each status it moves through. */
async function watch(
  ctx: RunContext,
  s: Session,
  id: string,
  onStatus: (status: string) => void,
): Promise<void> {
  for (let i = 0; i < 30; i++) {
    const res = await authed(ctx, s, 'GET', `${s.info.payments}/transactions/${id}`);
    const { transaction } = (await res.json()) as { transaction?: { status: string } };
    if (transaction) {
      onStatus(transaction.status);
      if (FINAL.has(transaction.status)) return;
    }
    await ctx.sleep(2_000);
  }
  ctx.note('gave-up', 'The transfer is taking longer than usual.');
}
