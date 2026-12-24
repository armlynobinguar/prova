import { toCurl } from '../ui/format.ts';
import type { Ready } from './build.ts';
import { fillerOf, REQUESTS, wordsOf, type Draft, type Pair, type Template } from './collection.ts';
import { namesIn, type Variable } from './variables.ts';

/** The request as a curl command. Its token is $TOKEN, never the real one. */
export function curlFor(r: Ready, from: string, to: string): string {
  const url = new URL(r.url);
  const body = r.body === null ? null : (JSON.parse(r.body) as unknown);
  const headers = r.headers.filter(([name]) => name.toLowerCase() !== 'content-type');
  const sameHost = (text: string) => text.replaceAll(from, to);
  return sameHost(
    toCurl(
      {
        method: r.method,
        path: url.pathname + url.search,
        headers: Object.fromEntries(headers.map(([n, v]) => [n.toLowerCase(), v])),
        requestBody: body,
      },
      to,
    ),
  );
}

export interface CodeOptions {
  draft: Draft;
  title: string;
  variables: readonly Variable[];
  /** This page's origin, which the code should not have in it. */
  origin: string;
}

export interface TestOptions extends CodeOptions {
  /** The scenario running, and whether the steps before this request can't finish with it on. */
  scenario: { id: string; name: string } | null;
  startLate: boolean;
  /** The status to expect, or null for any 2xx. */
  status: number | null;
}

/** How each request's answer is read for what it fills. */
const TAKES: Record<string, (answer: string) => string> = {
  token: (a) => `${a}.token`,
  sender_id: (a) => `${a}.id`,
  receiver_id: (a) => `${a}.id`,
  quote_id: (a) => `${a}.id`,
  transaction_id: (a) => `${a}.id`,
  pay_to: (a) => `${a}.stellar_account_id`,
  memo: (a) => `${a}.stellar_memo`,
  memo_type: (a) => `${a}.stellar_memo_type`,
  interactive_url: (a) => `${a}.url`,
  sep24_id: (a) => `${a}.id`,
  sep6_id: (a) => `${a}.id`,
  withdraw_to: (a) => `${a}.account_id`,
  withdraw_memo: (a) => `${a}.memo`,
  usdc: (a) =>
    `${a}.assets.map((x: { asset: string }) => x.asset).find((x: string) => x.startsWith('stellar:USDC:'))`,
};
const TOML_KEYS: Record<string, string> = {
  auth_server: 'WEB_AUTH_ENDPOINT',
  kyc_server: 'KYC_SERVER',
  quote_server: 'ANCHOR_QUOTE_SERVER',
  transfer_server: 'DIRECT_PAYMENT_SERVER',
  sep24_server: 'TRANSFER_SERVER_SEP0024',
  sep6_server: 'TRANSFER_SERVER',
  signing_key: 'SIGNING_KEY',
};

const quoted = (text: string) =>
  `'${JSON.stringify(text).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`;
/** A variable can have any name; a constant can't have one of these. */
const TAKEN =
  /^(anchor|key|step|send|toml|server|signed|answer|app|scenarios|await|async|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|function|if|import|in|instanceof|interface|let|new|null|package|private|protected|public|return|static|super|switch|this|throw|true|try|typeof|var|void|while|with|yield)$/;
const ident = (name: string) => (name !== 'anchor' && TAKEN.test(name) ? `${name}_` : name);

/** A text with {{names}} as an expression: 'text', name or `text ${name}`. */
function expr(text: string): string {
  const only = /^\{\{\s*(\w+)\s*\}\}$/.exec(text);
  if (only) return ident(only[1]!);
  if (namesIn(text).length === 0) return quoted(text);
  const escaped = text.replace(/[\\`]|\$(?=\{)/g, '\\$&');
  return `\`${escaped.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, n: string) => `\${${ident(n)}}`)}\``;
}

/** `name: value`, or just `name` when they are the same. */
const entryOf = (key: string, value: string) =>
  key === value ? key : `${/^[A-Za-z_]\w*$/.test(key) ? key : quoted(key)}: ${value}`;

const BARE = '\u0001';
/** A JSON body as an object literal. A {{name}} outside quotes is a number. */
function bodyExpr(body: string, indent: string): string {
  const inStrings = body.replace(/"(?:[^"\\]|\\.)*"|\{\{\s*(\w+)\s*\}\}/g, (m, bare?: string) =>
    bare === undefined ? m : `"\\u0001${bare}"`,
  );
  const walk = (v: unknown, pad: string): string => {
    if (typeof v === 'string') return v.startsWith(BARE) ? `Number(${ident(v.slice(1))})` : expr(v);
    if (typeof v !== 'object' || v === null) return JSON.stringify(v);
    const inner = `${pad}  `;
    const isList = Array.isArray(v);
    const parts = isList
      ? v.map((x) => walk(x, inner))
      : Object.entries(v).map(([k, x]) => entryOf(k, walk(x, inner)));
    const [open, close] = isList ? '[]' : '{}';
    if (parts.length === 0) return `${open}${close}`;
    return `${open}\n${parts.map((p) => `${inner}${p},`).join('\n')}\n${pad}${close}`;
  };
  return walk(JSON.parse(inStrings), indent);
}

const pairsExpr = (pairs: readonly Pair[]) =>
  `{ ${pairs.map((p) => entryOf(p.name, expr(p.value))).join(', ')} }`;

function urlExpr(d: Draft): string {
  const params = d.params.filter((p) => p.name.trim() !== '');
  if (params.length === 0) return expr(d.url);
  const base = d.url + (d.url.includes('?') ? '&' : '?');
  const unique = new Set(params.map((p) => p.name)).size === params.length;
  const query = unique
    ? pairsExpr(params)
    : `[${params.map((p) => `[${expr(p.name)}, ${expr(p.value)}]`).join(', ')}]`;
  const start = expr(base);
  // Both halves go into one template: `${server}/customer?${new URLSearchParams(…)}`
  const inside = start.startsWith('`') ? start.slice(1, -1) : start.slice(1, -1).replace(/`/g, '\\`');
  return `\`${inside}\${new URLSearchParams(${query})}\``;
}

/** The arguments after the method: URL, headers and body, without empty ends. */
function args(d: Draft, pad: string): string {
  const headers = d.headers.filter((h) => h.name.trim() !== '' && h.name.toLowerCase() !== 'content-type');
  const hasBody = d.method !== 'GET' && d.body.trim() !== '';
  const out = [urlExpr(d)];
  if (headers.length > 0 || hasBody) out.push(headers.length > 0 ? pairsExpr(headers) : '{}');
  if (hasBody) out.push(bodyExpr(d.body, pad));
  return out.join(', ');
}

const answerOf = (id: string) => `${id.replace(/-(\w)/g, (_m, c: string) => c.toUpperCase())}Answer`;

interface Plan {
  /** What has to run first, in order. */
  steps: Template[];
  /** Values written into the code. */
  given: [string, string][];
  needsKey: boolean;
  needed: Set<string>;
  /** Nothing fills these, and they have no value. */
  missing: string[];
}

/** What a request needs: the requests that fill its variables, and theirs, down to the ones with a value. */
export function planFor(draft: Draft, variables: readonly Variable[]): Plan {
  const steps = new Set<Template>();
  const given = new Map<string, string>();
  const needed = new Set<string>();
  const missing: string[] = [];
  let needsKey = false;
  const need = (name: string): void => {
    if (needed.has(name) || name === 'anchor') return;
    needed.add(name);
    const v = variables.find((x) => x.name === name);
    const filler = fillerOf(name);
    if (name === 'account' && v?.from !== 'you') return void (needsKey = true);
    // A secret someone typed is not written out: the code gets its own.
    if (v && v.value !== '' && (filler === undefined || (v.from === 'you' && !v.secret)))
      return void given.set(name, v.value);
    if (!filler) return void missing.push(name);
    steps.add(filler);
    if (filler.id === 'challenge') needsKey = true;
    for (const n of namesIn(wordsOf(filler))) need(n);
  };
  for (const name of namesIn(wordsOf(draft))) need(name);
  return {
    steps: REQUESTS.filter((r) => steps.has(r)),
    given: [...given],
    needsKey,
    needed,
    missing,
  };
}

/** The lines both kinds of code share: constants, then each step and what it fills, then the request. */
function lines(o: CodeOptions, plan: Plan, beforeLast: string[]): string[] {
  const draft = local(o.draft, o.origin);
  const out: string[] = [];
  for (const [name, value] of plan.given) out.push(`const ${ident(name)} = ${quoted(value)};`);
  if (plan.needsKey) {
    out.push('const key = Keypair.random(); // a test account: it needs no funds');
    if (plan.needed.has('account')) out.push('const account = key.publicKey();');
  }
  if (out.length > 0) out.push('');
  for (const t of plan.steps) {
    const answer = t.id === 'toml' ? 'toml' : answerOf(t.id);
    out.push(`const ${answer} = await step(${quoted(t.title)}, '${t.method}', ${args(t, '')});`);
    const fills = t.fills.filter((f) => plan.needed.has(f));
    if (t.id === 'toml') {
      out.push(
        `const server = (name: string) => new RegExp(\`^\${name}="(.*)"\`, 'm').exec(toml)?.[1] ?? '';`,
      );
      for (const f of fills) out.push(`const ${f} = server('${TOML_KEYS[f]}');`);
    } else if (t.id === 'challenge') {
      out.push(
        '// Before signing, a real app checks that the anchor’s SIGNING_KEY signed it, for this network.',
      );
      out.push(
        `const signed = TransactionBuilder.fromXDR(${answer}.transaction, ${answer}.network_passphrase);`,
      );
      out.push('signed.sign(key);', 'const signed_challenge = signed.toXDR();');
    } else for (const f of fills) out.push(`const ${f} = ${TAKES[f]!(answer)};`);
    out.push('');
  }
  out.push(...beforeLast, `// ${o.title.replace(/\s+/g, ' ')}`);
  out.push(`const answer = await send('${draft.method}', ${args(draft, '')});`);
  return out;
}

/** {{anchor}} where someone wrote this page's own address. */
function local(d: Draft, origin: string): Draft {
  const swap = (text: string) => text.replaceAll(origin, '{{anchor}}');
  const pairs = (ps: Pair[]) => ps.map((p) => ({ name: p.name, value: swap(p.value) }));
  return { ...d, url: swap(d.url), params: pairs(d.params), headers: pairs(d.headers), body: swap(d.body) };
}

const STELLAR = `import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';`;

const helpers = (
  request: string,
) => `/** Sends one request. JSON goes out and comes back as JSON, and stellar.toml as text. */
async function send(method: string, url: string, headers: Record<string, string> = {}, body?: unknown) {
  const json = body === undefined ? {} : { 'Content-Type': 'application/json' };
  const res = await ${request}(url, {
    method,
    headers: { ...headers, ...json },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  const isJson = (res.headers.get('content-type') ?? '').includes('json');
  return { status: res.status, ok: res.ok, data: isJson ? JSON.parse(text) : text };
}`;

const STEP = `/** A request the last one depends on: no use going on without it. */
async function step(name: string, ...request: Parameters<typeof send>) {
  const { ok, status, data } = await send(...request);
  if (!ok) throw new Error(\`\${name} answered \${status}: \${JSON.stringify(data)}\`);
  return data;
}`;

/** A script that gets to the request by itself: it logs in, registers people and so on, as far as it needs. */
export function scriptFor(o: CodeOptions, anchor: string): string {
  const plan = planFor(local(o.draft, o.origin), o.variables);
  return `${[
    `// Run it with: npx tsx request.ts${plan.needsKey ? '\n// First: npm install @stellar/stellar-sdk' : ''}`,
    ...(plan.needsKey && plan.steps.some((s) => s.id === 'challenge')
      ? [STELLAR, '']
      : plan.needsKey
        ? [`import { Keypair } from '@stellar/stellar-sdk';`, '']
        : ['export {};', '']),
    `const anchor = process.env.ANCHOR ?? ${quoted(anchor)};`,
    '',
    helpers('fetch'),
    '',
    ...(plan.steps.length > 0 ? [STEP, ''] : []),
    ...lines(o, plan, []),
    'console.log(answer.status, answer.data);',
  ].join('\n')}\n`;
}

/** A Vitest test of the same: its own anchor in memory, the scenario that was running, and the status to expect. */
export function testFor(o: TestOptions): string {
  const plan = planFor(local(o.draft, o.origin), o.variables);
  const signs = plan.steps.some((s) => s.id === 'challenge');
  const start = o.scenario ? [`scenarios.start(${quoted(o.scenario.id)}); // ${o.scenario.name}`, ''] : [];
  const name = o.title + (o.scenario ? `, with “${o.scenario.name}” running` : '');
  const inside = [
    ...(o.startLate ? [] : start),
    ...lines(o, plan, o.startLate ? start : []),
    '',
    o.status === null ? 'expect(answer.ok).toBe(true);' : `expect(answer.status).toBe(${o.status});`,
  ];
  // Nothing of ours has a line break inside a string, so indenting is safe.
  const indented = inside.flatMap((l) => l.split('\n')).map((l) => (l ? `  ${l}` : l));
  return `${[
    `// Save it in packages/playground/test/ as request.test.ts, then: pnpm test`,
    `import { createAnchor, loadConfig } from '@prova/anchor';`,
    signs ? STELLAR : `import { Keypair } from '@stellar/stellar-sdk';`,
    `import { expect, test } from 'vitest';`,
    '',
    `const anchor = 'https://anchor.prova.test';`,
    `const { app${o.scenario ? ', scenarios' : ''} } = createAnchor({`,
    '  config: loadConfig({',
    '    PROVA_PUBLIC_URL: anchor,',
    '    PROVA_SIGNING_SECRET: Keypair.random().secret(),',
    `    PROVA_JWT_SECRET: 'a secret for tests, 32 characters or more',`,
    '  }),',
    '});',
    '',
    helpers('app.request'),
    '',
    ...(plan.steps.length > 0 ? [STEP, ''] : []),
    `test(${quoted(name)}, async () => {`,
    ...indented,
    '});',
  ].join('\n')}\n`;
}

/** Requests that can't succeed while a scenario runs, so nothing after them is reached. */
const BLOCKS: Record<string, string> = {
  'sep10.wrong-network': 'token',
  'sep10.bad-signature': 'token',
  'sep12.needs-info': 'transfer',
  'sep12.rejected': 'transfer',
  'sep38.pair-declined': 'quote',
  'sep31.anchor-5xx': 'transfer',
};

/**
 * Whether a test should start the scenario just before its last request,
 * because a step on the way there can't finish with it on.
 */
export function startsLate(scenario: string, draft: Draft, variables: readonly Variable[]): boolean {
  const blocked = BLOCKS[scenario];
  return blocked !== undefined && planFor(draft, variables).steps.some((s) => s.id === blocked);
}
