import { StrKey } from '@stellar/stellar-sdk';
import { Hono, type Context } from 'hono';
import type { AnchorEnv } from '../app.ts';
import { parseSubject } from '../auth/subject.ts';
import { readBody, text, type BodyFields } from '../body.ts';
import type { AnchorConfig } from '../config.ts';
import { sepError } from '../errors.ts';
import { requireTransferAuth } from '../transfer/auth.ts';
import type { TransferDesk } from '../transfer/desk.ts';
import { readCallback, transferLookupRoutes } from '../transfer/lookup.ts';
import type { TransferKind } from '../transfer/transaction.ts';
import { sep24Info } from './info.ts';
import {
  detailsPage,
  donePage,
  expiredPage,
  linkExpiredPage,
  moreInfo,
  moreInfoPage,
  PAGE_FIELDS,
  unknownPage,
} from './page.ts';

export interface Sep24Deps {
  config: AnchorConfig;
  desk: TransferDesk;
  now: () => number;
}

/**
 * SEP-24 interactive deposits and withdrawals, mounted at /sep24. The wallet
 * opens a transaction, shows the anchor's page in a popup, and follows the
 * transaction until it is final. GET /info and the page itself need no token.
 */
export function sep24Routes({ config, desk, now }: Sep24Deps) {
  const routes = new Hono<AnchorEnv>();
  const auth = requireTransferAuth(config, now);

  routes.get('/info', (c) => c.json(sep24Info(desk)));

  const start = (kind: TransferKind) => async (c: Context<AnchorEnv>) => {
    const subject = parseSubject(c.get('account')!);
    if (!subject)
      return c.json({ type: 'authentication_required', error: 'Invalid SEP-10 token subject' }, 403);
    const body = await readBody(c.req.raw);
    if (!body.ok) return sepError(c, 400, body.error);
    const f = body.fields;
    const assetCode = text(f, 'asset_code');
    const assetProblem = desk.assetProblem(assetCode, kind);
    if (assetProblem) return sepError(c, 400, assetProblem);
    const issuer = text(f, 'asset_issuer');
    if (issuer !== undefined && issuer !== desk.asset.issuer)
      return sepError(c, 400, `asset_issuer must be ${desk.asset.issuer}`);
    const amount = text(f, 'amount');
    if (amount !== undefined) {
      const problem = desk.amountProblem(amount);
      if (problem) return sepError(c, 400, problem);
    }
    const account = text(f, 'account') ?? subject.muxed ?? subject.account;
    if (!StrKey.isValidEd25519PublicKey(account) && !StrKey.isValidMed25519PublicKey(account))
      return sepError(c, 400, `account must be a Stellar account, got "${account}"`);
    const memoType = text(f, 'memo_type');
    if (memoType !== undefined && !['id', 'text', 'hash'].includes(memoType))
      return sepError(c, 400, 'memo_type must be id, text or hash');
    const callback = readCallback(text(f, 'on_change_callback'));
    if (!callback.ok) return sepError(c, 400, callback.error);
    desk.tick();
    const tx = desk.open({
      sep: 'SEP-24',
      kind,
      sub: subject.sub,
      account,
      amount: amount ?? null,
      memo: text(f, 'memo') ?? null,
      memoType: memoType ?? null,
      fundingMethod: null,
      callbackUrl: callback.url,
      quoteId: text(f, 'quote_id') ?? null,
    });
    return c.json({ type: 'interactive_customer_info_needed', url: desk.interactiveUrl(tx), id: tx.id });
  };

  routes.post('/transactions/deposit/interactive', auth, start('deposit'));
  routes.post('/transactions/withdraw/interactive', auth, start('withdrawal'));

  routes.use('/transaction', auth);
  routes.use('/transactions', auth);
  routes.route('/', transferLookupRoutes(desk, 'SEP-24'));

  const limits = () => `${desk.rules.minAmount} to ${desk.rules.maxAmount}`;

  // The popup. A browser opens it, so the token in the URL stands in for the SEP-10 one.
  routes.get('/interactive', (c) => {
    desk.tick();
    const token = c.req.query('token') ?? '';
    const tx = desk.byToken(token);
    if (!tx) return c.html(unknownPage(), 404);
    if (tx.status === 'expired') return c.html(expiredPage(tx), 410);
    if (!desk.tokenLive(tx)) return c.html(linkExpiredPage(), 403);
    const missing = desk.rules.pageFields.filter((name) => !tx.answers[name]);
    const firstDone = tx.answers.amount !== undefined && PAGE_FIELDS.every((name) => tx.answers[name]);
    if (firstDone && missing.length > 0) return c.html(moreInfoPage(tx, token, missing));
    return c.html(detailsPage(tx, token, limits()));
  });

  routes.post('/interactive', async (c) => {
    const body = await readBody(c.req.raw);
    const fields: BodyFields = body.ok ? body.fields : {};
    const token = text(fields, 'token') ?? c.req.query('token') ?? '';
    desk.tick();
    const tx = desk.byToken(token);
    if (!tx) return c.html(unknownPage(), 404);
    if (tx.status === 'expired') return c.html(expiredPage(tx), 410);
    if (!desk.tokenLive(tx)) return c.html(linkExpiredPage(), 403);
    for (const [name, value] of Object.entries(fields)) {
      if (name !== 'token' && typeof value === 'string' && value.trim() !== '')
        tx.answers[name] = value.trim();
    }
    const amount = tx.answers.amount;
    const problem = amount === undefined ? 'amount is required' : desk.amountProblem(amount);
    if (problem) return c.html(detailsPage(tx, token, limits(), problem), 400);
    const blank = PAGE_FIELDS.filter((name) => !tx.answers[name]);
    if (blank.length > 0)
      return c.html(detailsPage(tx, token, limits(), `Please fill in ${blank.join(', ')}`), 400);
    const missing = desk.rules.pageFields.filter((name) => !tx.answers[name]);
    if (missing.length > 0) return c.html(moreInfoPage(tx, token, missing));
    desk.finishPage(tx, amount!);
    return c.html(donePage(tx));
  });

  // more_info_url: the transaction's status page. Its id is its only key, as a link in an email would be.
  routes.get('/more_info', (c) => {
    desk.tick();
    const id = c.req.query('id') ?? '';
    const tx = desk.byId(id);
    if (!tx) return c.html(unknownPage(), 404);
    return c.html(moreInfo(tx));
  });

  return routes;
}
