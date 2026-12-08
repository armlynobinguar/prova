import { Hono } from 'hono';
import type { AnchorEnv } from '../app.ts';
import type { AnchorConfig } from '../config.ts';
import { renderStellarToml } from './toml.ts';

/** SEP-1 requires the toml to be readable cross-origin, as text/plain. */
export function sep1Routes(config: AnchorConfig) {
  const toml = renderStellarToml(config);
  const routes = new Hono<AnchorEnv>();
  routes.get('/.well-known/stellar.toml', (c) => {
    c.header('Access-Control-Allow-Origin', '*');
    c.header('Content-Type', 'text/plain; charset=utf-8');
    return c.body(toml);
  });
  return routes;
}
