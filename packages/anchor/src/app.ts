import { Keypair } from '@stellar/stellar-sdk';
import { Hono } from 'hono';
import type { AnchorConfig } from './config.ts';
import { sepError } from './errors.ts';

export interface AppDeps {
  config: AnchorConfig;
  /** Seconds since epoch. Injected so tests can move time. */
  now?: () => number;
}

/** Builds the mock anchor's HTTP app. No I/O happens until a request arrives. */
export function createApp(deps: AppDeps) {
  const { config } = deps;
  const signingKey = Keypair.fromSecret(config.signingSecret).publicKey();
  const app = new Hono();

  app.get('/health', (c) =>
    c.json({ status: 'ok', homeDomain: config.homeDomain, network: config.networkPassphrase, signingKey }),
  );

  app.notFound((c) => sepError(c, 404, `No route for ${c.req.method} ${c.req.path}`));
  app.onError((err, c) => {
    console.error(err);
    return sepError(c, 500, 'Prova hit an internal error. The call was recorded.');
  });

  return app;
}
