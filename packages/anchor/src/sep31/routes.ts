import { Hono, type Context } from 'hono';
import type { AnchorEnv } from '../app.ts';
import { requireAuth } from '../auth/require.ts';
import { parseSubject } from '../auth/subject.ts';
import { readBody, text } from '../body.ts';
import type { AnchorConfig } from '../config.ts';
import { sepError } from '../errors.ts';
import type { KycRules } from '../sep12/rules.ts';
import type { CustomerStore } from '../sep12/store.ts';
import type { Market } from '../sep38/market.ts';
import type { QuoteStore } from '../sep38/quotes.ts';
import type { Sep31Desk } from './desk.ts';
import { sep31Info } from './info.ts';
import { readTransactionRequest } from './request.ts';

export interface Sep31Deps {
  config: AnchorConfig;
  desk: Sep31Desk;
  market: Market;
  quotes: QuoteStore;
  customers: CustomerStore;
  kyc: KycRules;
  now: () => number;
}

/** SEP-31 direct payments, mounted at /sep31. Everything but GET /info needs SEP-10. */
export function sep31Routes({ config, desk, market, quotes, customers, kyc, now }: Sep31Deps) {
  const routes = new Hono<AnchorEnv>();
  const auth = requireAuth(config, { now });
  const asset = { code: 'USDC', issuer: config.usdcIssuer, id: `stellar:USDC:${config.usdcIssuer}` };

  routes.get('/info', (c) => c.json(sep31Info(asset.code, desk.rules, market)));

  routes.post('/transactions', auth, async (c) => {
    const subject = parseSubject(c.get('account')!);
    if (!subject) return sepError(c, 401, 'Invalid SEP-10 token subject');
    const body = await readBody(c.req.raw);
    if (!body.ok) return sepError(c, 400, body.error);
    desk.tick();
    const req = readTransactionRequest(body.fields, {
      subject,
      asset,
      rules: desk.rules,
      market,
      quotes,
      customers,
      kyc,
      now: now(),
    });
    if (!req.ok) return c.json(req.error.body, req.error.status);
    const tx = desk.open(req.value, subject.sub);
    return c.json(
      {
        id: tx.id,
        stellar_account_id: tx.stellarAccountId,
        stellar_memo_type: tx.stellarMemoType,
        stellar_memo: tx.stellarMemo,
      },
      201,
    );
  });

  const owned = (c: Context<AnchorEnv>) => {
    desk.tick();
    return desk.find(c.req.param('id') ?? '', c.get('account')!);
  };

  routes.get('/transactions/:id', auth, (c) => {
    const tx = owned(c);
    if (!tx) return sepError(c, 404, `No transaction with id ${c.req.param('id')}`);
    return c.json({ transaction: desk.view(tx) });
  });

  routes.put('/transactions/:id/callback', auth, async (c) => {
    const tx = owned(c);
    if (!tx) return sepError(c, 404, `No transaction with id ${c.req.param('id')}`);
    const body = await readBody(c.req.raw);
    if (!body.ok) return sepError(c, 400, body.error);
    const url = text(body.fields, 'url');
    if (url === undefined) return sepError(c, 400, 'url is required');
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return sepError(c, 400, `url must be an absolute URL, got "${url}"`);
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return sepError(c, 400, 'url must be http or https');
    }
    desk.setCallback(tx, url);
    return c.body(null, 204);
  });

  // PATCH /transactions/:id is deprecated in SEP-31: updates go through SEP-12 now.
  routes.patch('/transactions/:id', auth, (c) =>
    sepError(c, 400, 'PATCH /transactions is deprecated: update customer info through SEP-12 instead'),
  );

  return routes;
}
