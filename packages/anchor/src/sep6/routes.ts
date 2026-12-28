import { StrKey } from '@stellar/stellar-sdk';
import { Hono, type Context } from 'hono';
import type { AnchorEnv } from '../app.ts';
import { parseSubject } from '../auth/subject.ts';
import type { AnchorConfig } from '../config.ts';
import { sepError } from '../errors.ts';
import type { KycRules } from '../sep12/rules.ts';
import type { CustomerStore } from '../sep12/store.ts';
import { requireTransferAuth } from '../transfer/auth.ts';
import type { TransferDesk } from '../transfer/desk.ts';
import { readCallback, transferLookupRoutes } from '../transfer/lookup.ts';
import type { Transfer, TransferKind } from '../transfer/transaction.ts';
import { sep6Info } from './info.ts';
import { customerInfoAnswer } from './kyc.ts';

export interface Sep6Deps {
  config: AnchorConfig;
  desk: TransferDesk;
  customers: CustomerStore;
  kyc: KycRules;
  now: () => number;
}

const FUNDING_METHODS = ['bank_account'];

/**
 * SEP-6 programmatic deposits and withdrawals, mounted at /sep6. Everything
 * travels in query strings and JSON: no popup. KYC goes through SEP-12, and
 * the anchor says what it is missing with a 403 the wallet must act on.
 */
export function sep6Routes({ config, desk, customers, kyc, now }: Sep6Deps) {
  const routes = new Hono<AnchorEnv>();
  const auth = requireTransferAuth(config, now);

  routes.get('/info', (c) => c.json(sep6Info(desk)));

  /** What GET /deposit and GET /withdraw share: the asset, amount, account, memo, callback and KYC. */
  const begin = (c: Context<AnchorEnv>, kind: TransferKind) => {
    const subject = parseSubject(c.get('account')!);
    if (!subject)
      return {
        error: c.json({ type: 'authentication_required', error: 'Invalid SEP-10 token subject' }, 403),
      };
    const q = (name: string) => {
      const v = c.req.query(name);
      return v === undefined || v === '' ? undefined : v;
    };
    const assetProblem = desk.assetProblem(q('asset_code'), kind);
    if (assetProblem) return { error: sepError(c, 400, assetProblem) };
    const amount = q('amount');
    if (amount !== undefined) {
      const problem = desk.amountProblem(amount);
      if (problem) return { error: sepError(c, 400, problem) };
    }
    const account = q('account') ?? (kind === 'withdrawal' ? (subject.muxed ?? subject.account) : undefined);
    if (account === undefined) return { error: sepError(c, 400, 'account is required') };
    if (!StrKey.isValidEd25519PublicKey(account) && !StrKey.isValidMed25519PublicKey(account))
      return { error: sepError(c, 400, `account must be a Stellar account, got "${account}"`) };
    const memoType = q('memo_type');
    if (memoType !== undefined && !['id', 'text', 'hash'].includes(memoType))
      return { error: sepError(c, 400, 'memo_type must be id, text or hash') };
    // `type` is the older name for funding_method; both are read.
    const fundingMethod = q('funding_method') ?? q('type');
    if (fundingMethod !== undefined && !FUNDING_METHODS.includes(fundingMethod))
      return { error: sepError(c, 400, `funding_method must be one of ${FUNDING_METHODS.join(', ')}`) };
    if (kind === 'withdrawal' && fundingMethod === undefined)
      return { error: sepError(c, 400, 'funding_method is required: bank_account') };
    const callback = readCallback(q('on_change_callback'));
    if (!callback.ok) return { error: sepError(c, 400, callback.error) };
    desk.tick();
    const answer = customerInfoAnswer(subject.sub, { desk, customers, kyc, now: now() });
    if (answer) return { error: c.json(answer, 403) };
    const tx = desk.open({
      sep: 'SEP-6',
      kind,
      sub: subject.sub,
      account,
      amount: amount ?? null,
      memo: q('memo') ?? null,
      memoType: memoType ?? null,
      fundingMethod: fundingMethod ?? 'bank_account',
      callbackUrl: callback.url,
      quoteId: q('quote_id') ?? null,
    });
    return { tx };
  };

  const limits = () => ({
    min_amount: Number(desk.rules.minAmount),
    max_amount: Number(desk.rules.maxAmount),
    fee_fixed: Number(desk.rules.feeFixed),
  });
  const eta = () => Math.max(desk.rules.fiatArrivalSeconds + desk.rules.processingSeconds, 1);

  routes.get('/deposit', auth, (c) => {
    const opened = begin(c, 'deposit');
    if ('error' in opened) return opened.error;
    const tx: Transfer = opened.tx;
    return c.json({
      id: tx.id,
      instructions: tx.instructions,
      how: 'Send USD by bank transfer to the account in instructions. Prova pretends it arrived.',
      eta: eta(),
      ...limits(),
      extra_info: { message: `Prova sends ${desk.asset.code} to ${tx.account} once the transfer lands` },
    });
  });

  routes.get('/withdraw', auth, (c) => {
    const opened = begin(c, 'withdrawal');
    if ('error' in opened) return opened.error;
    const tx: Transfer = opened.tx;
    return c.json({
      id: tx.id,
      account_id: tx.withdrawAnchorAccount,
      memo_type: tx.withdrawMemoType,
      memo: tx.withdrawMemo,
      eta: eta(),
      ...limits(),
      extra_info: { message: 'Pay with exactly this memo: it is how Prova tells your payment apart' },
    });
  });

  routes.use('/transaction', auth);
  routes.use('/transactions', auth);
  routes.route('/', transferLookupRoutes(desk, 'SEP-6'));

  return routes;
}
