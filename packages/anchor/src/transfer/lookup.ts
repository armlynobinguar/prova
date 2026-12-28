import { Hono } from 'hono';
import type { AnchorEnv } from '../app.ts';
import { sepError } from '../errors.ts';
import type { TransferDesk } from './desk.ts';
import type { TransferKind, TransferSep } from './transaction.ts';

const KINDS: Record<string, TransferKind> = { deposit: 'deposit', withdrawal: 'withdrawal' };

/**
 * GET /transaction and GET /transactions, which SEP-24 and SEP-6 define the
 * same way. Call them only after `requireTransferAuth`: they read the subject.
 */
export function transferLookupRoutes(desk: TransferDesk, sep: TransferSep) {
  const routes = new Hono<AnchorEnv>();

  routes.get('/transaction', (c) => {
    desk.tick();
    const sub = c.get('account')!;
    const id = c.req.query('id');
    const stellarTransactionId = c.req.query('stellar_transaction_id');
    const externalTransactionId = c.req.query('external_transaction_id');
    if (!id && !stellarTransactionId && !externalTransactionId)
      return sepError(c, 400, 'Send id, stellar_transaction_id or external_transaction_id');
    const tx = id
      ? desk.find(id, sub, sep)
      : desk.findBy(
          {
            ...(stellarTransactionId ? { stellarTransactionId } : {}),
            ...(externalTransactionId ? { externalTransactionId } : {}),
          },
          sub,
          sep,
        );
    if (!tx) return sepError(c, 404, `No transaction ${id ?? stellarTransactionId ?? externalTransactionId}`);
    return c.json({ transaction: desk.view(tx) });
  });

  routes.get('/transactions', (c) => {
    desk.tick();
    const assetCode = c.req.query('asset_code');
    if (!assetCode) return sepError(c, 400, 'asset_code is required');
    const kindParam = c.req.query('kind');
    if (kindParam !== undefined && !KINDS[kindParam])
      return sepError(c, 400, 'kind must be deposit or withdrawal');
    const limitParam = c.req.query('limit');
    const limit = limitParam === undefined ? undefined : Number(limitParam);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1))
      return sepError(c, 400, 'limit must be a positive whole number');
    const olderParam = c.req.query('no_older_than');
    const noOlderThan = olderParam === undefined ? undefined : Date.parse(olderParam);
    if (noOlderThan !== undefined && Number.isNaN(noOlderThan))
      return sepError(c, 400, 'no_older_than must be a UTC ISO 8601 time');
    const pagingId = c.req.query('paging_id');
    const list = desk.list(c.get('account')!, sep, {
      assetCode,
      ...(kindParam ? { kind: KINDS[kindParam]! } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(noOlderThan !== undefined ? { noOlderThan } : {}),
      ...(pagingId ? { pagingId } : {}),
    });
    return c.json({ transactions: list.map((tx) => desk.view(tx)) });
  });

  return routes;
}

/** An on_change_callback a wallet sent: absolute http(s), or an error. SEP-24's `postMessage` means none. */
export function readCallback(
  value: string | undefined,
): { ok: true; url: string | null } | { ok: false; error: string } {
  if (value === undefined || value === 'postMessage') return { ok: true, url: null };
  if (!URL.canParse(value))
    return { ok: false, error: `on_change_callback must be an absolute URL, got "${value}"` };
  if (!/^https?:$/.test(new URL(value).protocol))
    return { ok: false, error: 'on_change_callback must be http or https' };
  return { ok: true, url: value };
}
