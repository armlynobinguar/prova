import { claimsOf } from '@prova/checks/token';
import type { Operation } from '@stellar/stellar-sdk';
import { Keypair, Networks, TransactionBuilder, WebAuth, type Transaction } from '@stellar/stellar-sdk';
import { isAuthError, isClientError, needToken, refused, secs, struck, unchecked } from '../finding.ts';
import { cite, type Reply } from '../http.ts';
import type { Finding, Probe, ProbeContext } from '../types.ts';

/**
 * Whether `key` signed the transaction. Done here with the SDK rather than the shared
 * checks' reader, which brings a second copy of the Stellar base library into the package.
 */
function signedBy(tx: Transaction, key: string): boolean {
  const pair = Keypair.fromPublicKey(key);
  const hash = tx.hash();
  return tx.signatures.some((s) => s.hint().equals(pair.signatureHint()) && pair.verify(hash, s.signature()));
}

/** A challenge as the anchor handed it out. */
interface Fresh {
  reply: Reply;
  xdr: string;
  passphrase: string;
  tx: Transaction;
}

/** Asks for a challenge for the probe account, or says why there is none to work with. */
async function freshChallenge(ctx: ProbeContext): Promise<Fresh | Finding> {
  const auth = ctx.learned.endpoints.auth;
  if (!auth) return unchecked('The stellar.toml names no WEB_AUTH_ENDPOINT');
  const reply = await ctx.http.send('SEP-10', 'GET', auth, {
    query: { account: ctx.keypair.publicKey(), home_domain: ctx.target.homeDomain },
  });
  const body = reply.body as { transaction?: unknown; network_passphrase?: unknown } | null;
  if (reply.status !== 200 || typeof body?.transaction !== 'string')
    return refused('No challenge came back for a fresh account', [cite(reply)]);
  const named = typeof body.network_passphrase === 'string' ? body.network_passphrase : null;
  if (named !== null && named !== Networks.TESTNET)
    return {
      ...refused(`The challenge is for "${named}", not Testnet: Prova won’t sign it`, [cite(reply)]),
      stop: named === Networks.PUBLIC,
    };
  try {
    const tx = TransactionBuilder.fromXDR(body.transaction, Networks.TESTNET);
    if (!('operations' in tx) || 'innerTransaction' in tx) throw new Error('a fee bump');
    return { reply, xdr: body.transaction, passphrase: Networks.TESTNET, tx: tx as Transaction };
  } catch (e) {
    return refused(`The challenge isn’t a transaction Prova can read: ${(e as Error).message}`, [
      cite(reply),
    ]);
  }
}

const isFresh = (v: Fresh | Finding): v is Fresh => 'xdr' in v;

/** The challenge the first probe got, read again, or unchecked when there isn't one. */
function kept(ctx: ProbeContext): { tx: Transaction; xdr: string } | Finding {
  const c = ctx.learned.challenge;
  if (!c) return unchecked('Needs the challenge the first SEP-10 probe asks for, and there was none');
  return { tx: TransactionBuilder.fromXDR(c.xdr, c.passphrase) as Transaction, xdr: c.xdr };
}

/** A probe that judges the challenge already fetched, with that request as its evidence. */
const onChallenge =
  (judge: (ctx: ProbeContext) => Promise<Finding>) =>
  async (ctx: ProbeContext): Promise<Finding> => {
    const finding = await judge(ctx);
    const call = ctx.learned.challenge?.call;
    return call ? { ...finding, calls: [call] } : finding;
  };

/** Signs a challenge as the probe account. */
function signed(xdr: string, ctx: ProbeContext): string {
  const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as Transaction;
  tx.sign(ctx.keypair);
  return tx.toXDR();
}

const post = (ctx: ProbeContext, transaction: string) =>
  ctx.http.send('SEP-10', 'POST', ctx.learned.endpoints.auth!, { json: { transaction } });

/** A request that needs a token, to see whether one is taken. Null when the toml names nothing guarded. */
export function guarded(ctx: ProbeContext, token: string | null): Promise<Reply> | null {
  const { kyc, payments, quotes } = ctx.learned.endpoints;
  if (kyc) return ctx.http.send('SEP-12', 'GET', `${kyc}/customer`, { token });
  if (payments)
    return ctx.http.send('SEP-31', 'GET', `${payments}/transactions/00000000-prova-probe`, { token });
  if (quotes) return ctx.http.send('SEP-38', 'GET', `${quotes}/quote/00000000-prova-probe`, { token });
  return null;
}

const challenge: Probe = {
  id: 'sep10.challenge',
  code: 'A1',
  group: 'SEP-10',
  name: 'Hands out a well-formed challenge',
  does: 'Prova asks WEB_AUTH_ENDPOINT for a challenge for a fresh Testnet account',
  expect:
    'answers a transaction with sequence 0 and only manageData operations, the first from the account with a 64-byte nonce',
  feeds: true,
  async run(ctx) {
    const fresh = await freshChallenge(ctx);
    if (!isFresh(fresh)) return fresh;
    ctx.learned.challenge = { xdr: fresh.xdr, passphrase: fresh.passphrase, call: fresh.reply.record };
    const { tx } = fresh;
    const problems: string[] = [];
    if (tx.sequence !== '0') problems.push(`its sequence number is ${tx.sequence}, not 0`);
    const ops = tx.operations;
    if (ops.length === 0) problems.push('it has no operations');
    if (ops.some((op) => op.type !== 'manageData')) problems.push('not every operation is manageData');
    const first = ops[0] as Operation.ManageData | undefined;
    if (first && first.source !== ctx.keypair.publicKey())
      problems.push(`the first operation’s source is ${first.source ?? 'missing'}, not the account`);
    const nonce = first?.value ? Buffer.from(first.value).length : 0;
    if (first && nonce !== 64) problems.push(`the nonce is ${nonce} bytes, not 64`);
    for (const op of ops.slice(1) as Operation.ManageData[])
      if (op.source !== tx.source) problems.push(`operation "${op.name}" isn’t from the anchor’s account`);
    const cited = [
      cite(fresh.reply),
      `${ops.length} operations: ${ops.map((o) => (o as Operation.ManageData).name ?? o.type).join(', ')}`,
    ];
    if (problems.length) return refused(`The challenge is malformed: ${problems.join('; ')}`, cited);
    return struck('The challenge has the shape SEP-10 gives it', cited);
  },
};

const signingKey: Probe = {
  id: 'sep10.signing-key',
  code: 'A2',
  group: 'SEP-10',
  name: 'Signs challenges with its SIGNING_KEY',
  does: 'Prova checks the challenge’s source account and signature against SIGNING_KEY in the stellar.toml',
  expect: 'builds the challenge from SIGNING_KEY’s account and signs it with that key, for Testnet',
  run: onChallenge(async (ctx) => {
    const c = kept(ctx);
    if (!('tx' in c)) return c;
    const key = ctx.learned.signingKey;
    if (!key) return unchecked('The stellar.toml has no valid SIGNING_KEY to check against');
    const cited = [
      `SIGNING_KEY = ${key}`,
      `Challenge source = ${c.tx.source}`,
      `${c.tx.signatures.length} signature(s)`,
    ];
    if (c.tx.source !== key)
      return refused(
        'The challenge comes from another account than SIGNING_KEY: a wallet must refuse it',
        cited,
      );
    if (!signedBy(c.tx, key))
      return refused('The challenge isn’t signed by SIGNING_KEY for Testnet: a wallet must refuse it', cited);
    return struck('Built and signed by the SIGNING_KEY in the stellar.toml', cited);
  }),
};

const homeDomain: Probe = {
  id: 'sep10.home-domain',
  code: 'A3',
  group: 'SEP-10',
  name: 'Names its home domain',
  does: 'Prova reads the name of the challenge’s first operation',
  expect: 'names it "<home domain> auth", for the domain the stellar.toml is on',
  run: onChallenge(async (ctx) => {
    const c = kept(ctx);
    if (!('tx' in c)) return c;
    const name = (c.tx.operations[0] as Operation.ManageData | undefined)?.name ?? '';
    const want = `${ctx.target.homeDomain} auth`;
    const cited = [`First operation: "${name}"`, `Home domain: ${ctx.target.homeDomain}`];
    if (name === want) return struck(`The challenge is for ${ctx.target.homeDomain}`, cited);
    return refused(
      `The challenge names "${name}", not "${want}": a wallet checking the domain refuses it`,
      cited,
    );
  }),
};

const webAuthDomain: Probe = {
  id: 'sep10.web-auth-domain',
  code: 'A4',
  group: 'SEP-10',
  name: 'Names its web_auth_domain',
  does: 'Prova looks for the web_auth_domain operation in the challenge',
  expect: 'has a web_auth_domain operation whose value is the host of WEB_AUTH_ENDPOINT',
  run: onChallenge(async (ctx) => {
    const c = kept(ctx);
    if (!('tx' in c)) return c;
    const want = new URL(ctx.learned.endpoints.auth!).host;
    const op = (c.tx.operations as Operation.ManageData[]).find((o) => o.name === 'web_auth_domain');
    const value = op?.value ? Buffer.from(op.value).toString('utf8') : null;
    const cited = [`web_auth_domain = ${value ?? '(missing)'}`, `WEB_AUTH_ENDPOINT host = ${want}`];
    if (value === null) return refused('The challenge has no web_auth_domain operation', cited);
    if (op!.source !== c.tx.source)
      return refused('The web_auth_domain operation isn’t from the anchor’s account', cited);
    if (value !== want) return refused(`web_auth_domain is ${value}, not ${want}`, cited);
    return struck(`web_auth_domain is ${want}`, cited);
  }),
};

const timeBounds: Probe = {
  id: 'sep10.time-bounds',
  code: 'A5',
  group: 'SEP-10',
  name: 'Gives challenges time bounds',
  does: 'Prova reads the challenge’s time bounds',
  expect: 'sets minTime and a maxTime a few minutes ahead, so a captured challenge soon stops working',
  run: onChallenge(async (ctx) => {
    const c = kept(ctx);
    if (!('tx' in c)) return c;
    const bounds = c.tx.timeBounds;
    const min = Number(bounds?.minTime ?? 0);
    const max = Number(bounds?.maxTime ?? 0);
    if (!bounds || max === 0)
      return refused('The challenge never expires: it has no maxTime', [
        `timeBounds = ${JSON.stringify(bounds ?? null)}`,
      ]);
    const left = max * 1000 - ctx.now();
    const cited = [
      `minTime ${new Date(min * 1000).toISOString()}, maxTime ${new Date(max * 1000).toISOString()}`,
      `Valid for ${secs((max - min) * 1000)}, ${secs(left)} left when Prova read it`,
    ];
    if (left <= 0) return refused('The challenge had already expired when it was handed out', cited);
    return struck(`The challenge lasts ${secs((max - min) * 1000)}`, cited);
  }),
};

const token: Probe = {
  id: 'sep10.token',
  code: 'A6',
  group: 'SEP-10',
  name: 'Swaps a signed challenge for a token',
  does: 'Prova signs the challenge with the account’s key and posts it back',
  expect: 'answers 200 with a JWT for the account that hasn’t expired',
  feeds: true,
  async run(ctx) {
    const c = ctx.learned.challenge;
    if (!c) return unchecked('Needs a challenge, and there was none');
    const transaction = signed(c.xdr, ctx);
    const reply = await post(ctx, transaction);
    const value = (reply.body as { token?: unknown } | null)?.token;
    if (reply.status !== 200 || typeof value !== 'string')
      return refused('A correctly signed challenge got no token', [cite(reply)]);
    const claims = claimsOf(value);
    const cited = [cite(reply)];
    if (!claims) return refused('The token isn’t a JWT', cited);
    cited.push(
      `sub ${claims.sub ?? '(missing)'}, expires ${claims.exp ? new Date(claims.exp * 1000).toISOString() : '(never)'}`,
    );
    ctx.learned.token = value;
    ctx.learned.signedChallenge = transaction;
    if (!claims.sub?.startsWith(ctx.keypair.publicKey()))
      return refused('The token is for another account than the one that signed', cited);
    if (claims.exp !== undefined && claims.exp * 1000 <= ctx.now())
      return refused('The token had already expired when it was issued', cited);
    return struck('A signed challenge got a token for the account', cited);
  },
};

const replay: Probe = {
  id: 'sep10.replay',
  code: 'A7',
  group: 'SEP-10',
  name: 'Refuses a replayed challenge',
  does: 'Prova posts the challenge it already swapped for a token again',
  expect: 'refuses it (4xx): each challenge gets one token',
  async run(ctx) {
    const transaction = ctx.learned.signedChallenge;
    if (!transaction) return unchecked('Needs a challenge that was swapped for a token, and none was');
    const reply = await post(ctx, transaction);
    if (isClientError(reply.status))
      return struck('The second use of the challenge was refused', [cite(reply)]);
    if (reply.status === 200)
      return refused('The same signed challenge got a second token: whoever captures one can log in', [
        cite(reply),
      ]);
    return refused(`A replayed challenge got ${reply.status || 'no answer'}, not a 4xx refusal`, [
      cite(reply),
    ]);
  },
};

const wrongKey: Probe = {
  id: 'sep10.wrong-key',
  code: 'A8',
  group: 'SEP-10',
  name: 'Refuses a challenge it didn’t sign',
  does: 'Prova builds its own challenge, signed by a random key instead of SIGNING_KEY, and posts it signed by the account',
  expect: 'refuses it (4xx): only challenges SIGNING_KEY signed count',
  async run(ctx) {
    if (!ctx.learned.endpoints.auth) return unchecked('The stellar.toml names no WEB_AUTH_ENDPOINT');
    const impostor = Keypair.random();
    const forged = WebAuth.buildChallengeTx(
      impostor,
      ctx.keypair.publicKey(),
      ctx.target.homeDomain,
      300,
      Networks.TESTNET,
      new URL(ctx.learned.endpoints.auth).host,
    );
    const reply = await post(ctx, signed(forged, ctx));
    const cited = [`Signed by ${impostor.publicKey()}, not SIGNING_KEY`, cite(reply)];
    if (isClientError(reply.status)) return struck('A challenge from another key was refused', cited);
    if (reply.status === 200) return refused('A challenge anyone could have made got a token', cited);
    return refused(`A forged challenge got ${reply.status || 'no answer'}, not a 4xx refusal`, cited);
  },
};

const unsignedByClient: Probe = {
  id: 'sep10.unsigned',
  code: 'A9',
  group: 'SEP-10',
  name: 'Refuses a challenge the account didn’t sign',
  does: 'Prova posts a fresh challenge back without signing it',
  expect: 'refuses it (4xx): the account’s signature is the proof',
  async run(ctx) {
    const fresh = await freshChallenge(ctx);
    if (!isFresh(fresh)) return unchecked(`No fresh challenge to try: ${fresh.reason}`, fresh.cited);
    const reply = await post(ctx, fresh.xdr);
    if (isClientError(reply.status)) return struck('An unsigned challenge was refused', [cite(reply)]);
    if (reply.status === 200) return refused('A challenge nobody signed got a token', [cite(reply)]);
    return refused(`An unsigned challenge got ${reply.status || 'no answer'}, not a 4xx refusal`, [
      cite(reply),
    ]);
  },
};

const expired: Probe = {
  id: 'sep10.expired',
  code: 'A10',
  group: 'SEP-10',
  name: 'Refuses an expired challenge',
  does: 'Prova gets a fresh challenge, waits until its maxTime has passed, then posts it signed',
  expect: 'refuses it (4xx)',
  async run(ctx) {
    const fresh = await freshChallenge(ctx);
    if (!isFresh(fresh)) return unchecked(`No fresh challenge to try: ${fresh.reason}`, fresh.cited);
    const max = Number(fresh.tx.timeBounds?.maxTime ?? 0);
    if (max === 0)
      return unchecked(
        'The challenge has no maxTime, so it never expires: see “Gives challenges time bounds”',
      );
    const waitMs = max * 1000 - ctx.now() + 1500;
    if (waitMs > ctx.maxWaitMs)
      return unchecked(
        `The challenge lasts another ${secs(waitMs)}, longer than Prova waits (${secs(ctx.maxWaitMs)}): pass --wait ${Math.ceil(waitMs / 1000) + 5} to sit it out`,
        [cite(fresh.reply)],
      );
    const transaction = signed(fresh.xdr, ctx);
    await ctx.wait(Math.max(0, waitMs), 'Prova waits out the challenge’s maxTime');
    const reply = await post(ctx, transaction);
    const cited = [
      cite(fresh.reply),
      `maxTime ${new Date(max * 1000).toISOString()}, posted at ${new Date(ctx.now()).toISOString()}`,
      cite(reply),
    ];
    if (isClientError(reply.status)) return struck('The expired challenge was refused', cited);
    if (reply.status === 200) return refused('A challenge past its maxTime still got a token', cited);
    return refused(`An expired challenge got ${reply.status || 'no answer'}, not a 4xx refusal`, cited);
  },
};

const tokenWorks: Probe = {
  id: 'sep10.token-works',
  code: 'A11',
  group: 'SEP-10',
  name: 'Takes its own token',
  does: 'Prova calls an endpoint that needs SEP-10 (SEP-12 GET /customer, or else SEP-31 or SEP-38) with the token',
  expect: 'lets the request through: no 401 or 403',
  async run(ctx) {
    const missing = needToken(ctx);
    if (missing) return missing;
    const call = guarded(ctx, ctx.learned.token);
    if (!call) return unchecked('The stellar.toml names no server that needs a token');
    const reply = await call;
    if (isAuthError(reply.status))
      return refused('The anchor refused the token it had just issued', [cite(reply)]);
    if (reply.status === 0 || reply.status >= 500)
      return refused(`The request with the token got ${reply.status || 'no answer'}`, [cite(reply)]);
    return struck('The token opened a guarded endpoint', [cite(reply)]);
  },
};

/** The token with another account in it and the anchor's signature kept. */
function withOtherSubject(token: string): string {
  const [head, , sig] = token.split('.');
  const payload = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
  payload.sub = Keypair.random().publicKey();
  return `${head}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${sig}`;
}

/** The token re-headed as alg "none", with no signature at all. */
function unsignedToken(token: string): string {
  const head = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  return `${head}.${token.split('.')[1]}.`;
}

const alteredToken: Probe = {
  id: 'sep10.altered-token',
  code: 'A12',
  group: 'SEP-10',
  name: 'Refuses an altered token',
  does: 'Prova sends the token with its account swapped, and again re-headed as alg "none" with no signature',
  expect: 'refuses both with 401 or 403',
  async run(ctx) {
    const missing = needToken(ctx);
    if (missing) return missing;
    const original = ctx.learned.token!;
    if (!claimsOf(original)) return unchecked('The token isn’t a JWT, so there is nothing to alter');
    const cited: string[] = [];
    const letIn: string[] = [];
    for (const [what, altered] of [
      ['another account', withOtherSubject(original)],
      ['alg none', unsignedToken(original)],
    ] as const) {
      const reply = await guarded(ctx, altered);
      if (!reply) return unchecked('The stellar.toml names no server that needs a token');
      cited.push(`${what}: ${cite(reply)}`);
      if (!isAuthError(reply.status)) letIn.push(what);
    }
    if (letIn.length) return refused(`A token with ${letIn.join(' and with ')} wasn’t refused`, cited);
    return struck('Both altered tokens were refused', cited);
  },
};

export const SEP10_PROBES: readonly Probe[] = [
  challenge,
  signingKey,
  homeDomain,
  webAuthDomain,
  timeBounds,
  token,
  replay,
  wrongKey,
  unsignedByClient,
  expired,
  tokenWorks,
  alteredToken,
];
