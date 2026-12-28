import { Hono } from 'hono';
import type { AnchorEnv } from '../app.ts';
import type { TransferDesk } from './desk.ts';
import type { TransferStore } from './store.ts';

/**
 * Prova's own view of SEP-24 and SEP-6, under /_prova: every deposit and
 * withdrawal with its history, whoever started it. Not part of any SEP.
 */
export function provaTransferRoutes(desk: TransferDesk, store: TransferStore) {
  const routes = new Hono<AnchorEnv>();

  routes.get('/transfers', (c) => {
    desk.tick();
    return c.json({
      transfers: store.list().map((tx) => ({
        ...desk.view(tx),
        sep: tx.sep,
        sub: tx.sub,
        history: tx.history,
        callback_url: tx.callbackUrl,
      })),
    });
  });
  routes.delete('/transfers', (c) => {
    store.clear();
    return c.body(null, 204);
  });

  return routes;
}
