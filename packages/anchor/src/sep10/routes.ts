import { Hono } from 'hono';
import type { AnchorEnv } from '../app.ts';
import type { AnchorConfig } from '../config.ts';
import { sepError } from '../errors.ts';
import { buildChallenge } from './challenge.ts';
import { UsedChallenges } from './replay.ts';
import { claimsFor, issueToken } from './token.ts';
import { verifyChallenge } from './verify.ts';

async function readTransaction(req: Request): Promise<string | undefined> {
  const type = req.headers.get('content-type') ?? '';
  if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) {
    const form = await req.formData();
    const value = form.get('transaction');
    return typeof value === 'string' ? value : undefined;
  }
  try {
    const body = (await req.json()) as { transaction?: unknown };
    return typeof body.transaction === 'string' ? body.transaction : undefined;
  } catch {
    return undefined;
  }
}

/** SEP-10 web authentication: GET /auth for a challenge, POST /auth for a token. */
export function sep10Routes(config: AnchorConfig, now: () => number) {
  const used = new UsedChallenges(config.challengeTtlSeconds);
  const routes = new Hono<AnchorEnv>();

  routes.get('/auth', (c) => {
    if (c.req.query('client_domain')) {
      return sepError(c, 400, 'client_domain is not supported by Prova yet');
    }
    const result = buildChallenge(config, {
      account: c.req.query('account'),
      memo: c.req.query('memo'),
      homeDomain: c.req.query('home_domain'),
    });
    if (!result.ok) return sepError(c, 400, result.error);
    return c.json({ transaction: result.transaction, network_passphrase: result.networkPassphrase });
  });

  routes.post('/auth', async (c) => {
    const nowSeconds = Math.floor(now() / 1000);
    const verified = verifyChallenge(config, await readTransaction(c.req.raw), nowSeconds);
    if (!verified.ok) return sepError(c, 400, verified.error);
    if (!used.claim(verified.challengeHash, nowSeconds)) {
      return sepError(c, 400, 'Challenge rejected: this challenge was already used');
    }
    c.set('account', verified.account);
    const token = await issueToken(config, claimsFor(config, verified, nowSeconds));
    return c.json({ token });
  });

  return routes;
}
