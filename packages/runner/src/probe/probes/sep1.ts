import { endpointsOf } from '@prova/checks/sep';
import { readTomlTop } from '@prova/checks/toml';
import { Networks, StrKey } from '@stellar/stellar-sdk';
import { refused, struck } from '../finding.ts';
import { cite } from '../http.ts';
import { isAllowedUrl } from '../target.ts';
import type { Probe, ProbeContext } from '../types.ts';

/** Asked for as a browser would, so the answer shows whether a web wallet could read it. */
const ORIGIN = 'https://wallet.prova.test';

const fetchToml = (ctx: ProbeContext) =>
  ctx.http.send('SEP-1', 'GET', ctx.target.tomlUrl, { headers: { accept: 'text/plain', origin: ORIGIN } });

const toml: Probe = {
  id: 'sep1.toml',
  code: 'T1',
  group: 'SEP-1',
  name: 'Serves a stellar.toml',
  does: 'Prova asks for /.well-known/stellar.toml on the home domain',
  expect: 'answers 200 with a stellar.toml Prova can read',
  feeds: true,
  async run(ctx) {
    const reply = await fetchToml(ctx);
    const top = reply.status === 200 ? readTomlTop(reply.text) : {};
    if (Object.keys(top).length === 0) {
      const why =
        reply.status === 200
          ? 'The stellar.toml has no top-level keys Prova can read'
          : `No stellar.toml at ${ctx.target.tomlUrl}`;
      return { ...refused(why, [cite(reply)]), stop: true };
    }
    ctx.learned.toml = top;
    ctx.learned.tomlCall = reply.record;
    const key = top.SIGNING_KEY ?? '';
    ctx.learned.signingKey = StrKey.isValidEd25519PublicKey(key) ? key : null;
    // Only endpoints Prova may call: https, or http on this machine.
    const endpoints = endpointsOf(top);
    for (const k of ['auth', 'kyc', 'quotes', 'payments'] as const) {
      const v = endpoints[k];
      if (v && isAllowedUrl(v)) ctx.learned.endpoints[k] = v;
    }
    return struck(`Read ${Object.keys(top).length} keys from the stellar.toml`, [cite(reply)]);
  },
};

const testnet: Probe = {
  id: 'sep1.testnet',
  code: 'T2',
  group: 'SEP-1',
  name: 'Is on Testnet',
  does: 'Prova reads NETWORK_PASSPHRASE from the stellar.toml',
  expect: `names the Testnet passphrase, "${Networks.TESTNET}"`,
  feeds: true,
  async run(ctx) {
    const passphrase = ctx.learned.toml?.NETWORK_PASSPHRASE;
    const cited = [`NETWORK_PASSPHRASE = ${passphrase === undefined ? '(missing)' : `"${passphrase}"`}`];
    const calls = ctx.learned.tomlCall ? [ctx.learned.tomlCall] : [];
    if (passphrase === Networks.TESTNET) return { ...struck('The stellar.toml names Testnet', cited), calls };
    const which =
      passphrase === Networks.PUBLIC
        ? 'the public network, where money is real'
        : `"${passphrase ?? 'no network'}"`;
    return {
      ...refused(
        `The stellar.toml names ${which}, not Testnet: Prova only probes Testnet, and stops here`,
        cited,
      ),
      stop: true,
      calls,
    };
  },
};

/** What a SEP-31 sending app reads from the toml, and what it is for. */
const NEEDED: [key: string, what: string][] = [
  ['SIGNING_KEY', 'SEP-10 challenges and callbacks are checked against it'],
  ['WEB_AUTH_ENDPOINT', 'SEP-10'],
  ['KYC_SERVER', 'SEP-12'],
  ['DIRECT_PAYMENT_SERVER', 'SEP-31'],
];

const fields: Probe = {
  id: 'sep1.fields',
  code: 'T3',
  group: 'SEP-1',
  name: 'Names what a SEP-31 sender needs',
  does: 'Prova reads SIGNING_KEY and the SEP-10, SEP-12, SEP-31 and SEP-38 servers from the stellar.toml',
  expect: 'names a valid SIGNING_KEY and each server, over https',
  async run(ctx) {
    const top = ctx.learned.toml ?? {};
    const problems: string[] = [];
    const cited: string[] = [];
    for (const [key, what] of NEEDED) {
      const value = top[key];
      if (!value) problems.push(`no ${key} (${what})`);
      else cited.push(`${key} = ${value}`);
    }
    if (top.SIGNING_KEY && !ctx.learned.signingKey)
      problems.push('SIGNING_KEY is not a Stellar account (G…)');
    for (const key of ['WEB_AUTH_ENDPOINT', 'KYC_SERVER', 'DIRECT_PAYMENT_SERVER', 'ANCHOR_QUOTE_SERVER']) {
      const value = top[key];
      if (value && !isAllowedUrl(value)) problems.push(`${key} is not https: Prova won’t send tokens to it`);
    }
    if (top.ANCHOR_QUOTE_SERVER) cited.push(`ANCHOR_QUOTE_SERVER = ${top.ANCHOR_QUOTE_SERVER}`);
    else
      cited.push('No ANCHOR_QUOTE_SERVER: SEP-38 quotes are optional for SEP-31, so its probes are left out');
    const calls = ctx.learned.tomlCall ? [ctx.learned.tomlCall] : [];
    if (problems.length) return { ...refused(`The stellar.toml has ${problems.join('; ')}`, cited), calls };
    return { ...struck('Names a valid SIGNING_KEY and every server SEP-31 needs', cited), calls };
  },
};

const cors: Probe = {
  id: 'sep1.cors',
  code: 'T4',
  group: 'SEP-1',
  name: 'Lets web wallets read it',
  does: `Prova asks for the stellar.toml as a page on ${ORIGIN} would`,
  expect: 'answers with Access-Control-Allow-Origin: *, as SEP-1 requires',
  async run(ctx) {
    const reply = await fetchToml(ctx);
    const allow = reply.headers.get('access-control-allow-origin');
    const type = reply.headers.get('content-type');
    const cited = [
      cite(reply),
      `Access-Control-Allow-Origin: ${allow ?? '(missing)'}`,
      `Content-Type: ${type ?? '(missing)'}`,
    ];
    if (allow === '*') return struck('Any origin can read the stellar.toml', cited);
    if (allow === ORIGIN) return refused('It echoes the origin instead of sending *, as SEP-1 asks', cited);
    return refused('A web wallet can’t read the stellar.toml: Access-Control-Allow-Origin isn’t *', cited);
  },
};

export const SEP1_PROBES: readonly Probe[] = [toml, testnet, fields, cors];
