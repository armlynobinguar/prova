import type { SepCall } from './call.ts';
import { TESTNET, type Known, type KnownTransaction } from './known.ts';
import { str } from './read.ts';
import { sameAmount } from './sep31.ts';
import { readPayment, type Payment } from './stellar.ts';
import { check, type Check, type Checker } from './types.ts';

/** The payment in a call: inside a submitted transaction, or the fields of a simulated one. */
export function paymentIn(call: Pick<SepCall, 'requestBody'>): Payment | null {
  const xdr = str(call.requestBody, 'tx');
  if (xdr) return readPayment(xdr, TESTNET);
  const amount = str(call.requestBody, 'amount');
  if (!amount) return null;
  const memo = str(call.requestBody, 'memo') ?? null;
  return {
    to: str(call.requestBody, 'to') ?? '',
    amount,
    memo,
    memoType: str(call.requestBody, 'memo_type') ?? (memo ? 'id' : 'none'),
  };
}

/** The transaction a payment is for: by memo, then by account, then the last one opened. */
function transactionFor(payment: Payment, known: Known): KnownTransaction | null {
  const all = [...known.transactions.values()].reverse();
  return (
    all.find((t) => t.memo !== null && t.memo === payment.memo) ??
    all.find((t) => t.account !== null && t.account === payment.to) ??
    all[0] ??
    null
  );
}

/** Whether a payment can belong to this tab's transfers. Any other is the app's own business. */
export function isOurs(call: Pick<SepCall, 'requestBody'>, known: Known): boolean {
  return known.transactions.size > 0 && paymentIn(call) !== null;
}

function checkMemo(payment: Payment, tx: KnownTransaction): Check {
  if (payment.memo === tx.memo && (tx.memoType === null || payment.memoType === tx.memoType))
    return check('memo', true, 'Memo matches stellar_memo', 'SEP-31');
  const text =
    payment.memo === null
      ? 'No memo: the anchor can’t tell whose payment this is'
      : 'Memo differs from stellar_memo on the transaction';
  return check('memo', false, text, 'SEP-31');
}

/** The Stellar payment carries the amount, memo and destination the transaction asked for. */
export const checkPayment: Checker = (call, known) => {
  const payment = paymentIn(call);
  const tx = payment && transactionFor(payment, known);
  if (!payment || !tx) return [];
  const out: Check[] = [];
  if (tx.amount !== null)
    out.push(
      sameAmount(payment.amount, tx.amount)
        ? check('amount', true, 'Amount equals amount_in', 'SEP-31')
        : check('amount', false, `Paid ${payment.amount}, but amount_in is ${tx.amount}`, 'SEP-31'),
    );
  if (tx.memo !== null) out.push(checkMemo(payment, tx));
  if (tx.account !== null && payment.to !== '')
    out.push(
      payment.to === tx.account
        ? check('destination', true, 'Destination matches stellar_account_id', 'SEP-31')
        : check('destination', false, 'Paid another account than stellar_account_id', 'SEP-31'),
    );
  return out;
};
