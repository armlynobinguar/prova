import { Keypair } from '@stellar/stellar-sdk';
import { Hono } from 'hono';
import { recordCalls, type CallVariables } from './calls/middleware.ts';
import { MemoryCallStore, type CallStore } from './calls/store.ts';
import type { AnchorConfig } from './config.ts';
import { sepError } from './errors.ts';
import { sep1Routes } from './sep1/routes.ts';
import { sep10Routes } from './sep10/routes.ts';

export interface AppDeps {
  config: AnchorConfig;
  /** Where calls are recorded. Defaults to memory. */
  calls?: CallStore;
  /** Milliseconds since epoch. Injected so tests can move time. */
  now?: () => number;
}

export type AnchorEnv = { Variables: CallVariables };

/** Builds the mock anchor's HTTP app. No I/O happens until a request arrives. */
export function createApp(deps: AppDeps) {
  const { config } = deps;
  const calls = deps.calls ?? new MemoryCallStore();
  const now = deps.now ?? Date.now;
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

  app.notFound((c) => sepError(c, 404, `No route for ${c.req.method} ${c.req.path}`));
  app.onError((err, c) => {
    console.error(err);
    return sepError(c, 500, 'Prova hit an internal error. The call was recorded.');
  });

  return app;
}
