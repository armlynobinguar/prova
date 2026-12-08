import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { ConfigError, loadConfig } from './config.ts';

try {
  const config = loadConfig();
  const app = createApp({ config });
  serve({ fetch: app.fetch, port: config.port }, () => {
    console.log(`prova anchor on ${config.publicUrl} (home domain ${config.homeDomain})`);
  });
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(2);
  }
  throw err;
}
