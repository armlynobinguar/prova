import { ConfigError, loadConfig } from './config.ts';
import { serveAnchor } from './serve.ts';

try {
  await serveAnchor({ config: loadConfig() });
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(2);
  }
  throw err;
}
