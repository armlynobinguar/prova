import { Keypair } from '@stellar/stellar-sdk';
import { Hono } from 'hono';
import { recordCalls, type CallVariables } from './calls/middleware.ts';
import { MemoryCallStore, type CallStore } from './calls/store.ts';
import type { AnchorConfig } from './config.ts';
import { sepError } from './errors.ts';
import { sep1Routes } from './sep1/routes.ts';
import { sep10Routes } from './sep10/routes.ts';
import { statusOf } from './sep12/kyc.ts';
import { kycRulesFromConfig, type KycRules } from './sep12/rules.ts';
import { sep12Routes } from './sep12/routes.ts';
import { MemoryCustomerStore, type CustomerStore } from './sep12/store.ts';
import { marketFromConfig, type Market } from './sep38/market.ts';
import { MemoryQuoteStore, type QuoteStore } from './sep38/quotes.ts';
import { sep38Routes } from './sep38/routes.ts';

export interface AppDeps {
  config: AnchorConfig;
  /** Where calls are recorded. Defaults to memory. */
  calls?: CallStore;
  /** Milliseconds since epoch. Injected so tests can move time. */
  now?: () => number;
  /** SEP-12 customers. Defaults to memory. */
  customers?: CustomerStore;
  /** How SEP-12 decides. Defaults to the PROVA_KYC_* settings. Kept by reference: change it and the next request sees it. */
  kyc?: KycRules;
  /** SEP-38 quotes. Defaults to memory. */
  quotes?: QuoteStore;
  /** What SEP-38 trades and charges. Defaults to the PROVA_QUOTE_* and PROVA_FIAT_RATES settings. Kept by reference. */
  market?: Market;
}

export type AnchorEnv = { Variables: CallVariables };

/** Builds the mock anchor's HTTP app. No I/O happens until a request arrives. */
export function createApp(deps: AppDeps) {
  const { config } = deps;
  const calls = deps.calls ?? new MemoryCallStore();
  const now = deps.now ?? Date.now;
  const customers = deps.customers ?? new MemoryCustomerStore();
  const kyc = deps.kyc ?? kycRulesFromConfig(config);
  const quotes = deps.quotes ?? new MemoryQuoteStore();
  const market = deps.market ?? marketFromConfig(config);
  const signingKey = Keypair.fromSecret(config.signingSecret).publicKey();
  const app = new Hono<AnchorEnv>();

  app.use('*', async (c, next) => {
    c.set('account', null);
    await next();
  });
  app.use('*', recordCalls(calls, now));

  app.get('/health', (c) =>
    c.json({ status: 'ok', homeDomain: config.homeDomain, network: config.networkPassphrase, signingKey }),
  );

  app.route('/', sep1Routes(config));
  app.route('/', sep10Routes(config, now));
  app.route('/sep12', sep12Routes({ config, customers, rules: kyc, now }));
  app.route('/sep38', sep38Routes({ config, market, quotes, now }));

  // Prova's own inspection API: what the app under test sent. Not part of any SEP.
  app.get('/_prova/calls', (c) => {
    const limit = Math.min(Number(c.req.query('limit') ?? 100) || 100, 1000);
    const sep = c.req.query('sep');
    return c.json({ calls: calls.list(sep ? { limit, sep } : { limit }) });
  });
  app.delete('/_prova/calls', (c) => {
    calls.clear();
    return c.body(null, 204);
  });
  // What SEP-12 and SEP-38 hold right now, with each customer's current status.
  app.get('/_prova/customers', (c) => {
    const at = now();
    return c.json({ customers: customers.list().map((cu) => ({ ...cu, status: statusOf(cu, kyc, at) })) });
  });
  app.delete('/_prova/customers', (c) => {
    customers.clear();
    return c.body(null, 204);
  });
  app.get('/_prova/quotes', (c) => {
    const at = now();
    return c.json({
      quotes: quotes.list().map((q) => ({ ...q.body, sub: q.sub, expired: at >= q.expiresAt })),
    });
  });
  app.delete('/_prova/quotes', (c) => {
    quotes.clear();
    return c.body(null, 204);
  });

  app.notFound((c) => sepError(c, 404, `No route for ${c.req.method} ${c.req.path}`));
  app.onError((err, c) => {
    console.error(err);
    return sepError(c, 500, 'Prova hit an internal error. The call was recorded.');
  });

  return app;
}
