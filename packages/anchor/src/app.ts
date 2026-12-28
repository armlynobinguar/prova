import { Keypair } from '@stellar/stellar-sdk';
import { Hono } from 'hono';
import { allowBrowsers } from './cors.ts';
import { provaSep31Routes } from './sep31/inspect.ts';
import { recordCalls, type CallVariables } from './calls/middleware.ts';
import { MemoryCallStore, type CallStore } from './calls/store.ts';
import type { AnchorConfig } from './config.ts';
import { sepError } from './errors.ts';
import { injectFaults, type Sleep } from './faults/middleware.ts';
import { coreScenarios } from './scenarios/core.ts';
import { ScenarioEngine } from './scenarios/engine.ts';
import { scenarioRoutes } from './scenarios/routes.ts';
import type { Scenario } from './scenarios/types.ts';
import { defaultFaultRules, type FaultRules } from './faults/rules.ts';
import { sep1Routes } from './sep1/routes.ts';
import { sep10Routes } from './sep10/routes.ts';
import { authRulesFromConfig, type AuthRules } from './sep10/rules.ts';
import { statusOf } from './sep12/kyc.ts';
import { kycRulesFromConfig, type KycRules } from './sep12/rules.ts';
import { sep12Routes } from './sep12/routes.ts';
import { MemoryCustomerStore, type CustomerStore } from './sep12/store.ts';
import { marketFromConfig, type Market } from './sep38/market.ts';
import { MemoryQuoteStore, type QuoteStore } from './sep38/quotes.ts';
import { sep38Routes } from './sep38/routes.ts';
import { MemoryCallbackLog, type CallbackLog, type Fetch } from './callbacks/send.ts';
import { MemoryPaymentLog, type PaymentLog } from './payments/incoming.ts';
import { Sep31Desk } from './sep31/desk.ts';
import { sep31Routes } from './sep31/routes.ts';
import { sep31RulesFromConfig, type Sep31Rules } from './sep31/rules.ts';
import { MemoryTransactionStore, type TransactionStore } from './sep31/store.ts';
import { sep24Routes } from './sep24/routes.ts';
import { sep6Routes } from './sep6/routes.ts';
import { TransferDesk } from './transfer/desk.ts';
import { provaTransferRoutes } from './transfer/inspect.ts';
import { defaultTransferRules, type TransferRules } from './transfer/rules.ts';
import { MemoryTransferStore, type TransferStore } from './transfer/store.ts';
import { transferScenarios } from './scenarios/transfers.ts';

export interface AppDeps {
  config: AnchorConfig;
  /** Where calls are recorded. Defaults to memory. */
  calls?: CallStore;
  /** Milliseconds since epoch. Injected so tests can move time. */
  now?: () => number;
  /** How SEP-10 behaves. Defaults to PROVA_JWT_TTL_SECONDS. Kept by reference. */
  auth?: AuthRules;
  /** Outages and latency. Defaults to none. Kept by reference. */
  faults?: FaultRules;
  /** Waits out added latency. Tests pass a fake. */
  sleep?: Sleep;
  /** SEP-12 customers. Defaults to memory. */
  customers?: CustomerStore;
  /** How SEP-12 decides. Defaults to the PROVA_KYC_* settings. Kept by reference: change it and the next request sees it. */
  kyc?: KycRules;
  /** SEP-38 quotes. Defaults to memory. */
  quotes?: QuoteStore;
  /** What SEP-38 trades and charges. Defaults to the PROVA_QUOTE_* and PROVA_FIAT_RATES settings. Kept by reference. */
  market?: Market;
  /** SEP-31 transactions. Defaults to memory. */
  transactions?: TransactionStore;
  /** How SEP-31 behaves. Defaults to the PROVA_SEP31_* settings. Kept by reference. */
  sep31?: Sep31Rules;
  /** Payments seen, matched or not. Defaults to memory. */
  payments?: PaymentLog;
  /** Callbacks sent. Defaults to memory. */
  callbacks?: CallbackLog;
  /** SEP-24 and SEP-6 deposits and withdrawals. Defaults to memory. */
  transferStore?: TransferStore;
  /** How SEP-24 and SEP-6 behave. Kept by reference. */
  transferRules?: TransferRules;
  /** Scenarios the engine can run. Defaults to the 14 core scenarios and the transfer scenarios. */
  scenarios?: Scenario[];
  /** Sends callbacks. Defaults to the global fetch; tests pass a fake. */
  fetch?: Fetch;
}

export type AnchorEnv = { Variables: CallVariables };

/** Builds the mock anchor's HTTP app. No I/O happens until a request arrives. */
export function createApp(deps: AppDeps): Hono<AnchorEnv> {
  return createAnchor(deps).app;
}

export interface Anchor {
  app: Hono<AnchorEnv>;
  desk: Sep31Desk;
  /** SEP-24 and SEP-6: the server ticks it along with the SEP-31 desk. */
  transfers: TransferDesk;
  scenarios: ScenarioEngine;
}

/** The app and the SEP-31 desk behind it, for the server to tick and feed payments to. */
export function createAnchor(deps: AppDeps): Anchor {
  const { config } = deps;
  const calls = deps.calls ?? new MemoryCallStore();
  const now = deps.now ?? Date.now;
  const customers = deps.customers ?? new MemoryCustomerStore();
  const auth = deps.auth ?? authRulesFromConfig(config);
  const faults = deps.faults ?? defaultFaultRules();
  const kyc = deps.kyc ?? kycRulesFromConfig(config);
  const quotes = deps.quotes ?? new MemoryQuoteStore();
  const market = deps.market ?? marketFromConfig(config);
  const transactions = deps.transactions ?? new MemoryTransactionStore();
  const payments = deps.payments ?? new MemoryPaymentLog();
  const callbacks = deps.callbacks ?? new MemoryCallbackLog();
  const sep31 = deps.sep31 ?? sep31RulesFromConfig(config);
  const desk = new Sep31Desk({
    store: transactions,
    rules: sep31,
    payments,
    callbacks,
    receivingAccount: config.receivingAccount,
    signingSecret: config.signingSecret,
    now,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  });
  const transferStore = deps.transferStore ?? new MemoryTransferStore();
  const transferRules = deps.transferRules ?? defaultTransferRules();
  const usdc = { code: 'USDC', issuer: config.usdcIssuer, id: `stellar:USDC:${config.usdcIssuer}` };
  const transfers = new TransferDesk({
    store: transferStore,
    rules: transferRules,
    payments,
    callbacks,
    customers,
    receivingAccount: config.receivingAccount,
    signingSecret: config.signingSecret,
    publicUrl: config.publicUrl,
    asset: usdc,
    now,
    memoTaken: (memo) => transactions.findByMemo(memo) !== undefined,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  });
  // Withdrawals are paid into the SEP-31 receiving account too: their memo says which is which.
  desk.shareAccount(
    (p) => transfers.receive(p),
    (memo) => transferStore.findByMemo(memo) !== undefined,
  );
  const scenarios = new ScenarioEngine(
    { auth, kyc, market, sep31, faults, transfers: transferRules },
    now,
    deps.scenarios ?? [...coreScenarios(config), ...transferScenarios(config)],
  );
  desk.onStatus((tx) => scenarios.onStatus(tx.status));
  const signingKey = Keypair.fromSecret(config.signingSecret).publicKey();
  const app = new Hono<AnchorEnv>();

  app.use('*', async (c, next) => {
    c.set('account', null);
    await next();
  });
  // Before recording, so a browser's preflights don't show up as calls your app made.
  app.use('*', allowBrowsers());
  app.use('*', recordCalls(calls, now));
  // A scenario step a request fires applies to that very request, so it goes before the faults.
  app.use('*', async (c, next) => {
    const path = c.req.path;
    if (!path.startsWith('/_prova') && !path.startsWith('/playground'))
      scenarios.onRequest(c.req.method, path);
    await next();
  });
  // After recording, so a failed call is still on the record for a check to judge.
  app.use('*', injectFaults(faults, now, deps.sleep));

  app.get('/health', (c) =>
    c.json({ status: 'ok', homeDomain: config.homeDomain, network: config.networkPassphrase, signingKey }),
  );

  app.route('/', sep1Routes(config));
  app.route('/', sep10Routes(config, now, auth));
  app.route('/sep12', sep12Routes({ config, customers, rules: kyc, now }));
  app.route('/sep38', sep38Routes({ config, market, quotes, now }));
  app.route('/sep31', sep31Routes({ config, desk, market, quotes, customers, kyc, now }));
  app.route('/sep24', sep24Routes({ config, desk: transfers, now }));
  app.route('/sep6', sep6Routes({ config, desk: transfers, customers, kyc, now }));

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

  app.route('/_prova', provaSep31Routes(desk, transactions, payments, callbacks, config, now));
  app.route('/_prova', provaTransferRoutes(transfers, transferStore));
  app.route('/_prova', scenarioRoutes(scenarios));

  app.notFound((c) => sepError(c, 404, `No route for ${c.req.method} ${c.req.path}`));
  app.onError((err, c) => {
    console.error(err);
    return sepError(c, 500, 'Prova hit an internal error. The call was recorded.');
  });

  return { app, desk, transfers, scenarios };
}
