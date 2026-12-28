import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { createAnchor } from './app.ts';
import type { AnchorConfig } from './config.ts';
import { PaymentWatcher } from './payments/watcher.ts';
import { mountPlayground } from './playground.ts';

export interface ServeOptions {
  config: AnchorConfig;
  /** The built playground. Defaults to the one next to this package. */
  playgroundDir?: string;
  log?: (line: string) => void;
  warn?: (line: string) => void;
}

export interface RunningAnchor {
  port: number;
  close: () => Promise<void>;
}

/** Serves the mock anchor and its playground on a port. Rejects when the port is taken. */
export async function serveAnchor(o: ServeOptions): Promise<RunningAnchor> {
  const { config, log = console.log, warn = console.error } = o;
  const { app, desk, transfers, scenarios } = createAnchor({ config });
  mountPlayground(app, o.playgroundDir);
  const server = await new Promise<ReturnType<typeof serve>>((resolve, reject) => {
    const s = serve({ fetch: app.fetch, port: config.port }, () => resolve(s));
    s.once('error', reject);
  });
  log(`prova anchor on ${config.publicUrl} (home domain ${config.homeDomain})`);

  // Payouts complete and quotes expire on time even when nobody is asking.
  // Scenario timer steps fire on time too.
  const ticking = setInterval(() => {
    desk.tick();
    transfers.tick();
    scenarios.tick();
  }, 1000);
  ticking.unref();

  let watcher: PaymentWatcher | null = null;
  if (config.watchPayments) {
    watcher = new PaymentWatcher({
      horizonUrl: config.horizonUrl,
      account: config.receivingAccount,
      onPayment: (p) => {
        const record = desk.receive(p);
        if (record) log(`payment ${p.id}: ${record.outcome} (${record.reason})`);
      },
      onError: (err) => warn(`Horizon: ${err instanceof Error ? err.message : String(err)}`),
    });
    watcher.start();
    log(`watching ${config.horizonUrl} for payments to ${config.receivingAccount}`);
  } else {
    log('not watching Horizon: pay transactions with POST /_prova/payments');
  }
  return {
    port: (server.address() as AddressInfo).port,
    close: async () => {
      clearInterval(ticking);
      watcher?.stop();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
