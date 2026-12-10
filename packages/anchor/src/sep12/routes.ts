import { Hono, type Context } from 'hono';
import type { AnchorEnv } from '../app.ts';
import { requireAuth } from '../auth/require.ts';
import { parseSubject, sameAccount, type Subject } from '../auth/subject.ts';
import { readBody, text, type BodyFields } from '../body.ts';
import type { AnchorConfig } from '../config.ts';
import { sepError } from '../errors.ts';
import { resolveCustomer, resolveWho, type Addressing } from './identity.ts';
import { applyFields, applyVerification, checkFields, viewCustomer } from './kyc.ts';
import type { KycRules } from './rules.ts';
import type { CustomerStore } from './store.ts';

export interface Sep12Deps {
  config: AnchorConfig;
  customers: CustomerStore;
  rules: KycRules;
  now: () => number;
}

const ADDRESS_KEYS = ['id', 'account', 'memo', 'memo_type', 'type', 'transaction_id'] as const;

function addressing(read: (key: string) => string | undefined): Addressing {
  const params: Addressing = {};
  for (const key of ADDRESS_KEYS) {
    const value = read(key);
    if (value !== undefined && value !== '') params[key] = value;
  }
  return params;
}

function subjectOf(c: Context<AnchorEnv>): Subject | null {
  const sub = c.get('account');
  return sub ? parseSubject(sub) : null;
}

/** SEP-12 KYC API, mounted at /sep12 and guarded by SEP-10. */
export function sep12Routes({ config, customers, rules, now }: Sep12Deps) {
  const routes = new Hono<AnchorEnv>();
  routes.use('*', requireAuth(config, { now }));

  routes.get('/customer', (c) => {
    const subject = subjectOf(c);
    if (!subject) return sepError(c, 401, 'Invalid SEP-10 token subject');
    const found = resolveCustomer(
      customers,
      subject,
      addressing((k) => c.req.query(k)),
    );
    if (!found.ok) return sepError(c, found.status, found.error);
    return c.json(viewCustomer(found.customer, found.who.type, rules, now()));
  });

  routes.put('/customer', async (c) => {
    const subject = subjectOf(c);
    if (!subject) return sepError(c, 401, 'Invalid SEP-10 token subject');
    const body = await readBody(c.req.raw);
    if (!body.ok) return sepError(c, 400, body.error);
    const found = resolveCustomer(
      customers,
      subject,
      addressing((k) => text(body.fields, k)),
    );
    if (!found.ok) return sepError(c, found.status, found.error);
    const invalid = checkFields(body.fields);
    if (invalid) return sepError(c, 400, invalid);

    const at = now();
    const customer = found.customer ?? customers.create(found.who, at);
    const applied = applyFields(customer, body.fields, rules, at);
    if (!applied.ok) return sepError(c, 400, applied.error);
    return c.json({ id: customer.id }, 202);
  });

  routes.put('/customer/verification', async (c) => {
    const subject = subjectOf(c);
    if (!subject) return sepError(c, 401, 'Invalid SEP-10 token subject');
    const body = await readBody(c.req.raw);
    if (!body.ok) return sepError(c, 400, body.error);
    const found = resolveCustomer(
      customers,
      subject,
      addressing((k) => text(body.fields, k)),
    );
    if (!found.ok) return sepError(c, found.status, found.error);
    if (!found.customer) return sepError(c, 404, 'No customer to verify: PUT /customer first');
    const at = now();
    const verified = applyVerification(found.customer, body.fields, rules, at);
    if (!verified.ok) return sepError(c, 400, verified.error);
    return c.json(viewCustomer(found.customer, found.customer.type, rules, at));
  });

  routes.put('/customer/callback', async (c) => {
    const subject = subjectOf(c);
    if (!subject) return sepError(c, 401, 'Invalid SEP-10 token subject');
    const body = await readBody(c.req.raw);
    if (!body.ok) return sepError(c, 400, body.error);
    const url = text(body.fields, 'url');
    if (!url) return sepError(c, 400, 'url is required');
    if (!isHttpUrl(url)) return sepError(c, 400, 'url must be an absolute http(s) URL');
    const found = resolveCustomer(
      customers,
      subject,
      addressing((k) => text(body.fields, k)),
    );
    if (!found.ok) return sepError(c, found.status, found.error);
    if (!found.customer) return sepError(c, 404, 'No customer for this account: PUT /customer first');
    found.customer.callbackUrl = url;
    found.customer.updatedAt = now();
    return c.body(null, 200);
  });

  routes.delete('/customer/:account', async (c) => {
    const subject = subjectOf(c);
    const account = c.req.param('account');
    if (!subject || !sameAccount(subject, account)) {
      return sepError(c, 401, `Not authenticated as ${account}`);
    }
    const body = c.req.header('content-length') === '0' ? null : await readBody(c.req.raw);
    const fields: BodyFields = body?.ok ? body.fields : {};
    const memo = text(fields, 'memo') ?? c.req.query('memo');
    const memoType = text(fields, 'memo_type') ?? c.req.query('memo_type');
    const resolved = resolveWho(subject, { account, memo, memo_type: memoType });
    if (!resolved.ok) {
      return sepError(c, resolved.status === 403 ? 401 : resolved.status, resolved.error);
    }
    const deleted = customers.delete(resolved.who.account, resolved.who.memo);
    if (deleted === 0) return sepError(c, 404, `No customer information for ${account}`);
    return c.body(null, 200);
  });

  return routes;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
