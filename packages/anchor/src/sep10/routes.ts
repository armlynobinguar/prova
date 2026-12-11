import { Hono } from 'hono';
import type { AnchorEnv } from '../app.ts';
import { readBody, text } from '../body.ts';
import type { AnchorConfig } from '../config.ts';
import { sepError } from '../errors.ts';
import { buildChallenge } from './challenge.ts';
import { UsedChallenges } from './replay.ts';
import { authRulesFromConfig, type AuthRules } from './rules.ts';
import { claimsFor, issueToken } from './token.ts';
import { verifyChallenge } from './verify.ts';

/**
 * SEP-10 web authentication: GET /auth for a challenge, POST /auth for a token.
 * `rules` is read on every request, so a scenario can change it mid-run.
 */
export function sep10Routes(
  config: AnchorConfig,
  now: () => number,
  rules: AuthRules = authRulesFromConfig(config),
) {
  const used = new UsedChallenges(config.challengeTtlSeconds);
  const routes = new Hono<AnchorEnv>();

  routes.get('/auth', (c) => {
    if (c.req.query('client_domain')) {
      return sepError(c, 400, 'client_domain is not supported by Prova yet');
    }
    const result = buildChallenge(
      config,
      {
        account: c.req.query('account'),
        memo: c.req.query('memo'),
        homeDomain: c.req.query('home_domain'),
      },
      rules,
    );
    if (!result.ok) return sepError(c, 400, result.error);
    return c.json({ transaction: result.transaction, network_passphrase: result.networkPassphrase });
  });

  routes.post('/auth', async (c) => {
    const nowSeconds = Math.floor(now() / 1000);
    const body = await readBody(c.req.raw);
    const transaction = body.ok ? text(body.fields, 'transaction') : undefined;
    const verified = verifyChallenge(config, transaction, nowSeconds);
    if (!verified.ok) return sepError(c, 400, verified.error);
    if (!used.claim(verified.challengeHash, nowSeconds)) {
      return sepError(c, 400, 'Challenge rejected: this challenge was already used');
    }
    c.set('account', verified.account);
    const token = await issueToken(config, claimsFor(config, verified, nowSeconds, rules.jwtTtlSeconds));
    return c.json({ token });
  });

  return routes;
}
