import type { Subject } from '../auth/subject.ts';
import { text, type BodyFields } from '../body.ts';
import { statusOf } from '../sep12/kyc.ts';
import type { KycRules } from '../sep12/rules.ts';
import type { CustomerStore } from '../sep12/store.ts';
import { formatDecimal, fromInt, mulDiv, parseDecimal, round } from '../sep38/decimal.ts';
import type { Market } from '../sep38/market.ts';
import { usableQuote, type Quote, type QuoteStore } from '../sep38/quotes.ts';
import type { Sep31Rules } from './rules.ts';
import type { FeeDetails } from './transaction.ts';

/** What POST /transactions may answer instead of 201, as SEP-31 shapes it. */
export type RequestError =
  | { status: 400; body: { error: 'customer_info_needed'; type: string } }
  | { status: 400 | 404; body: { error: string } };

/** A request that passed every check: everything needed to open the transaction. */
export interface TransactionRequest {
  amountIn: string;
  amountInAsset: string;
  amountOut: string;
  amountOutAsset: string;
  fee: FeeDetails;
  quote: Quote | null;
  senderId: string;
  receiverId: string;
  refundMemo: string | null;
  refundMemoType: string | null;
}

export interface RequestContext {
  subject: Subject;
  /** The Stellar asset SEP-31 receives, in SEP-38 form. */
  asset: { code: string; issuer: string; id: string };
  rules: Sep31Rules;
  market: Market;
  quotes: QuoteStore;
  customers: CustomerStore;
  kyc: KycRules;
  now: number;
}

type Result = { ok: true; value: TransactionRequest } | { ok: false; error: RequestError };

const fail = (error: string, status: 400 | 404 = 400): Result => ({
  ok: false,
  error: { status, body: { error } },
});

const STELLAR_DECIMALS = 7;
const REFUND_MEMO_TYPES = ['id', 'text', 'hash'];

/**
 * Checks a POST /transactions body the way a strict receiving anchor would:
 * the asset, the amount against the limits, both customers (registered by this
 * sender over SEP-12 and ACCEPTED), and the quote when there is one. The first
 * problem wins, with the message a developer needs to fix it.
 */
export function readTransactionRequest(fields: BodyFields, ctx: RequestContext): Result {
  const code = text(fields, 'asset_code');
  if (code === undefined) return fail('asset_code is required');
  if (code !== ctx.asset.code) return fail(`asset_code ${code} is not received here: send ${ctx.asset.code}`);
  const issuer = text(fields, 'asset_issuer');
  if (issuer !== undefined && issuer !== ctx.asset.issuer) {
    return fail(`asset_issuer ${issuer} is not the issuer of ${code} here: use ${ctx.asset.issuer}`);
  }

  const rawAmount = text(fields, 'amount');
  if (rawAmount === undefined) return fail('amount is required');
  const amount = parseDecimal(rawAmount, STELLAR_DECIMALS);
  if (amount === null || amount === 0n) {
    return fail(`amount must be a positive number with at most 7 decimals, got "${rawAmount}"`);
  }
  const min = parseDecimal(ctx.rules.minAmount)!;
  const max = parseDecimal(ctx.rules.maxAmount)!;
  if (amount < min) return fail(`amount is below the minimum of ${ctx.rules.minAmount} ${code}`);
  if (amount > max) return fail(`amount is above the maximum of ${ctx.rules.maxAmount} ${code}`);

  const sender = checkCustomer(fields, 'sender_id', 'sep31-sender', ctx);
  if (!sender.ok) return sender;
  const receiver = checkCustomer(fields, 'receiver_id', 'sep31-receiver', ctx);
  if (!receiver.ok) return receiver;

  const refundMemo = text(fields, 'refund_memo') ?? null;
  const refundMemoType = text(fields, 'refund_memo_type') ?? null;
  if ((refundMemo === null) !== (refundMemoType === null)) {
    return fail('Send refund_memo and refund_memo_type together');
  }
  if (refundMemoType !== null && !REFUND_MEMO_TYPES.includes(refundMemoType)) {
    return fail(`refund_memo_type must be one of ${REFUND_MEMO_TYPES.join(', ')}`);
  }

  const destination = text(fields, 'destination_asset');
  const quoteId = text(fields, 'quote_id');
  const base = {
    amountIn: formatDecimal(amount, STELLAR_DECIMALS),
    amountInAsset: ctx.asset.id,
    senderId: sender.id,
    receiverId: receiver.id,
    refundMemo,
    refundMemoType,
  };

  if (quoteId === undefined) {
    if (ctx.rules.quotesRequired) return fail('quote_id is required: get a firm quote from SEP-38 first');
    if (destination !== undefined && destination !== ctx.asset.id) {
      return fail(`Paying out ${destination} needs a quote: send a quote_id from SEP-38 POST /quote`);
    }
    const fee = round(
      mulDiv(amount, fromInt(ctx.market.feeBps), fromInt(10_000), 'up'),
      STELLAR_DECIMALS,
      'up',
    );
    return {
      ok: true,
      value: {
        ...base,
        amountOut: formatDecimal(amount - fee, STELLAR_DECIMALS),
        amountOutAsset: ctx.asset.id,
        fee: { total: formatDecimal(fee, STELLAR_DECIMALS), asset: ctx.asset.id },
        quote: null,
      },
    };
  }

  const usable = usableQuote(ctx.quotes, quoteId, ctx.subject.sub, ctx.now);
  if (!usable.ok) return fail(usable.error, usable.status);
  const quote = usable.quote;
  if (quote.body.sell_asset !== ctx.asset.id) {
    return fail(
      `Quote ${quoteId} sells ${quote.body.sell_asset}, but this transaction sends ${ctx.asset.id}`,
    );
  }
  if (parseDecimal(quote.body.sell_amount) !== amount) {
    return fail(
      `amount ${rawAmount} does not match quote ${quoteId}'s sell_amount of ${quote.body.sell_amount}`,
    );
  }
  if (destination !== undefined && destination !== quote.body.buy_asset) {
    return fail(
      `destination_asset ${destination} does not match quote ${quoteId}'s buy_asset ${quote.body.buy_asset}`,
    );
  }
  return {
    ok: true,
    value: {
      ...base,
      amountOut: quote.body.buy_amount,
      amountOutAsset: quote.body.buy_asset,
      fee: quote.body.fee,
      quote,
    },
  };
}

function checkCustomer(
  fields: BodyFields,
  key: 'sender_id' | 'receiver_id',
  type: string,
  ctx: RequestContext,
): { ok: true; id: string } | { ok: false; error: RequestError } {
  const id = text(fields, key);
  const needed = {
    ok: false as const,
    error: { status: 400 as const, body: { error: 'customer_info_needed' as const, type } },
  };
  if (id === undefined) return needed;
  const customer = ctx.customers.get(id);
  const owned =
    customer !== undefined &&
    customer.account === ctx.subject.account &&
    (ctx.subject.memo === null || customer.memo === ctx.subject.memo);
  if (!owned) return needed;
  if (customer.type !== type) {
    return {
      ok: false,
      error: { status: 400, body: { error: `${key} ${id} is a ${customer.type} customer, not ${type}` } },
    };
  }
  const status = statusOf(customer, ctx.kyc, ctx.now);
  if (status === 'NEEDS_INFO') return needed;
  if (status === 'PROCESSING') {
    return {
      ok: false,
      error: {
        status: 400,
        body: {
          error: `${key} ${id} is still being reviewed (PROCESSING): try again when SEP-12 says ACCEPTED`,
        },
      },
    };
  }
  if (status === 'REJECTED') {
    return {
      ok: false,
      error: {
        status: 400,
        body: { error: `${key} ${id} was REJECTED by SEP-12 and cannot send or receive` },
      },
    };
  }
  return { ok: true, id };
}
