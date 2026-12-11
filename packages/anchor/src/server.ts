import { serve } from '@hono/node-server';
import { createAnchor } from './app.ts';
import { ConfigError, loadConfig } from './config.ts';
import { PaymentWatcher } from './payments/watcher.ts';
import { mountPlayground } from './playground.ts';

try {
  const config = loadConfig();
  const { app, desk, scenarios } = createAnchor({ config });
  mountPlayground(app);
  serve({ fetch: app.fetch, port: config.port }, () => {
    console.log(`prova anchor on ${config.publicUrl} (home domain ${config.homeDomain})`);
  });

  // Payouts complete and quotes expire on time even when nobody is asking.
  // Scenario timer steps fire on time too.
  setInterval(() => {
    desk.tick();
    scenarios.tick();
  }, 1000).unref();

  if (config.watchPayments) {
    const watcher = new PaymentWatcher({
      horizonUrl: config.horizonUrl,
      account: config.receivingAccount,
      onPayment: (p) => {
        const record = desk.receive(p);
        if (record) console.log(`payment ${p.id}: ${record.outcome} (${record.reason})`);
      },
      onError: (err) => console.error(`Horizon: ${err instanceof Error ? err.message : String(err)}`),
    });
    watcher.start();
    console.log(`watching ${config.horizonUrl} for payments to ${config.receivingAccount}`);
  } else {
    console.log('not watching Horizon: pay transactions with POST /_prova/payments');
  }
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(2);
  }
  throw err;
}
