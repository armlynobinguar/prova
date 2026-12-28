import { Judge, type Check } from '@prova/checks';
import type { SepCall } from '@prova/checks/call';
import { endpointsOf, sepRoute, type Endpoints } from '@prova/checks/sep';
import { bearerOf, claimsOf } from '@prova/checks/token';
import { readTomlTop } from '@prova/checks/toml';
import type { Keypair } from '@stellar/stellar-base';
import { signChallenge } from '../flow/auth.ts';
import type { Exchange, FetchLike } from '../flow/exchange.ts';
import type { Options } from '../flow/session.ts';
import { pathOf } from '../flow/toml.ts';
import { build, type Problem, type Ready } from './build.ts';
import {
  draftOf,
  fillerOf,
  REQUESTS,
  requestById,
  VARIABLES,
  wordsOf,
  type Draft,
  type Template,
} from './collection.ts';
import { History, type Entry, type Store } from './history.ts';
import { namesIn, Variables } from './variables.ts';

export interface BenchOptions {
  /** Where requests go: the anchor serving this page, or the one running in the tab. */
  send: FetchLike;
  /** This page's origin, and so its anchor's. Nothing is sent anywhere else. */
  origin: string;
  store?: Store | null;
  /** The scenario the anchor is running, to keep with each answer. */
  running?: () => { name: string; expect: string } | null;
  now?: () => number;
  newId?: () => string;
}

/** Everything one request and its answer tell, whoever sent it. */
interface Sent {
  request: Ready;
  at: number;
  ms: number;
  status: number;
  error: string | null;
  answerHeaders: [string, string][];
  answer: string;
}

const parse = (text: string | null): unknown => {
  if (text === null || text === '') return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/**
 * The workbench without its page: sends requests by hand, takes in those of
 * the guided run, judges both against the SEPs, keeps them, and fills the
 * variables the next request needs.
 */
export class Bench {
  readonly vars = new Variables(VARIABLES);
  readonly history: History;
  private judge = new Judge();
  private keypair: Keypair | null = null;
  /** The anchor's own name for itself, from its stellar.toml. It can differ from this page's, e.g. behind a port map. */
  private publicOrigin: string | null = null;
  private passphrase: string | null = null;
  private endpoints: Endpoints[] = [];
  /** Every secret that was ever filled in, to take it out of what is kept. */
  private secrets = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly o: BenchOptions) {
    this.history = new History(o.store ?? null);
    this.now = o.now ?? Date.now;
    this.newId = o.newId ?? (() => crypto.randomUUID());
  }

  get origin(): string {
    return this.o.origin;
  }

  onChange(fn: () => void): void {
    this.listeners.add(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }

  /** A new test account and these options. Values that belonged to the old account go. */
  begin(keypair: Keypair, options: Options, o: { keepHistory?: boolean } = {}): void {
    this.keypair = keypair;
    this.vars.clear();
    this.judge = new Judge();
    this.endpoints = [];
    this.secrets.clear();
    if (!o.keepHistory) this.history.clear();
    this.vars.set('anchor', this.origin, null);
    this.vars.set('account', keypair.publicKey(), null);
    this.vars.set('amount', options.amount, null);
    if (options.payout !== 'usdc') this.vars.set('buy_asset', options.payout, null);
    this.vars.set('delivery_method', options.deliveryMethod, null);
    this.changed();
  }

  setVariable(name: string, value: string): void {
    this.vars.set(name, value, 'you');
    if (this.vars.get(name)?.secret) this.remember(name, value);
    this.changed();
  }

  readonly valueOf = (name: string): string => this.vars.value(name);

  build(draft: Draft) {
    return build(draft, this.valueOf, this.origin);
  }

  /** What the SEPs would say of a request if it were sent now, or what stops it from being sent. */
  ahead(draft: Draft): { problem: Problem } | { checks: Check[] | null } {
    const built = this.build(draft);
    if (!built.ok) return { problem: built.problem };
    const call = this.callOf(built.request, this.now());
    return { checks: call && this.judge.concerns(call) ? this.judge.ahead(call) : null };
  }

  /** Sends a request. A problem comes back instead when it can't be sent as it is. */
  async send(draft: Draft, requestId: string | null, title: string): Promise<Entry | Problem> {
    const built = this.build(draft);
    if (!built.ok) return built.problem;
    const { request } = built;
    const at = this.now();
    let sent: Sent;
    try {
      const res = await this.o.send(request.url, {
        method: request.method,
        headers: request.headers,
        ...(request.body === null ? {} : { body: request.body }),
      });
      const answer = await res.text();
      const answerHeaders = [...res.headers];
      sent = { request, at, ms: this.now() - at, status: res.status, error: null, answerHeaders, answer };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      sent = { request, at, ms: this.now() - at, status: 0, error, answerHeaders: [], answer: '' };
    }
    return this.take(sent, requestId, title, false);
  }

  /** Which of the collection's requests a draft amounts to, and what to call it. */
  identify(draft: Draft): { id: string | null; title: string } {
    const built = this.build(draft);
    const template = built.ok ? requestById(matchOf(built.request, this.endpoints)) : undefined;
    const path = built.ok ? new URL(built.request.url).pathname : draft.url;
    return { id: template?.id ?? null, title: template?.title ?? `${draft.method} ${path}` };
  }

  /** The requests that fill these names, with those that fill what they need in turn, in order. */
  fillersFor(names: readonly string[]): Template[] {
    const found = new Set<Template>();
    const look = (name: string) => {
      const filler = fillerOf(name);
      if (this.valueOf(name) !== '' || !filler || found.has(filler)) return;
      found.add(filler);
      namesIn(wordsOf(filler)).forEach(look);
    };
    names.forEach(look);
    return REQUESTS.filter((r) => found.has(r));
  }

  /** Sends what fills these names. Stops at, and returns, the first that doesn't do its part. */
  async fillIn(names: readonly string[]): Promise<Entry | null> {
    for (const t of this.fillersFor(names)) {
      const sent = await this.send(draftOf(t), t.id, t.title);
      if ('kind' in sent) return null;
      if (t.fills.some((f) => this.valueOf(f) === '')) return sent;
    }
    return null;
  }

  /** Takes in a request the guided run made, as if it had been sent from here. */
  takeGuided(e: Exchange): void {
    const headers: [string, string][] = Object.entries(e.headers).map(([name, value]) => [name, value]);
    if (e.token) headers.splice(0, 1, ['authorization', `Bearer ${e.token}`]);
    const body = e.requestBody === null ? null : JSON.stringify(e.requestBody, null, 2);
    const request: Ready = { method: e.method, url: this.origin + e.path, headers, body };
    const { at, ms, status, answerHeaders, raw: answer } = e;
    const template = requestById(matchOf(request, this.endpoints));
    const sent: Sent = { request, at, ms, status, error: null, answerHeaders, answer };
    this.take(sent, template?.id ?? null, template?.title ?? `${e.method} ${e.path}`, true);
  }

  private take(sent: Sent, requestId: string | null, title: string, guided: boolean): Entry {
    const { request, status, answer } = sent;
    const draft = this.callOf(request, sent.at);
    const call = draft && {
      ...draft,
      ms: sent.ms,
      status,
      responseBody: parse(answer),
      ...(sent.error === null ? {} : { error: sent.error }),
    };
    const checks = call && this.judge.concerns(call) ? this.judge.add(call) : null;
    if (status >= 200 && status < 300 && requestId) this.fill(requestId, parse(answer));
    const running = this.o.running?.() ?? null;
    const entry: Entry = {
      id: this.newId(),
      at: sent.at,
      requestId,
      title,
      method: request.method,
      url: request.url,
      headers: request.headers.map(([name, value]) => [name, this.hide(value)]),
      body: request.body === null ? null : this.hide(request.body),
      status,
      error: sent.error,
      ms: sent.ms,
      size: new TextEncoder().encode(answer).length,
      answerHeaders: sent.answerHeaders,
      answer,
      checks,
      scenario: running && { name: running.name, expect: running.expect },
      guided,
    };
    this.history.add(entry);
    this.changed();
    return entry;
  }

  /** The request as the checks see it. Null when no SEP has anything to say about it. */
  private callOf(r: Ready, at: number): Omit<SepCall, 'status' | 'responseBody' | 'ms'> | null {
    // The checks compare with stellar.toml, so they need the name the anchor has there.
    const url = new URL(r.url);
    const seen = this.publicOrigin ? new URL(url.pathname + url.search, this.publicOrigin) : url;
    const body = parse(r.body);
    const route = sepRoute(r.method, seen, body, this.endpoints);
    if (!route) return null;
    const token = bearerOf(r.headers.find(([name]) => name.toLowerCase() === 'authorization')?.[1]);
    return {
      id: this.newId(),
      at,
      method: r.method,
      url: seen.href,
      ...route,
      bearer: token !== null,
      claims: token === null ? null : claimsOf(token),
      requestBody: body,
    };
  }

  private fill(requestId: string, answer: unknown): void {
    if (requestId === 'toml' && typeof answer === 'string') this.learn(answer);
    if (requestId === 'challenge') return this.sign(answer);
    const template = requestById(requestId);
    for (const [name, found] of Object.entries(template?.read?.(answer) ?? {})) {
      if (found === undefined) continue;
      // This anchor's servers, reached the way this page reaches it.
      const value = name.endsWith('_server') ? this.origin + pathOf(found) : found;
      this.vars.set(name, value, requestId);
      if (this.vars.get(name)?.secret) this.remember(name, value);
    }
  }

  private learn(toml: string): void {
    const top = readTomlTop(toml);
    this.endpoints = [endpointsOf(top)];
    this.passphrase = top.NETWORK_PASSPHRASE ?? null;
    const auth = top.WEB_AUTH_ENDPOINT;
    this.publicOrigin = auth && URL.canParse(auth) ? new URL(auth).origin : null;
  }

  /** Signs a challenge with the test account, unless a wallet should refuse it. */
  private sign(answer: unknown): void {
    if (!this.keypair) return;
    const signed = signChallenge(
      answer,
      { signingKey: this.vars.value('signing_key'), networkPassphrase: this.passphrase ?? '' },
      this.keypair,
    );
    if (!signed.ok)
      return this.vars.empty('signed_challenge', `The playground didn’t sign it. ${signed.error}.`);
    this.vars.set('signed_challenge', signed.xdr, 'challenge');
    this.remember('signed_challenge', signed.xdr);
  }

  private remember(name: string, value: string): void {
    if (value.length >= 8) this.secrets.set(value, name);
  }

  /** Puts {{token}} back where a token was. */
  private hide(text: string): string {
    let out = text;
    for (const [value, name] of this.secrets) out = out.replaceAll(value, `{{${name}}}`);
    return out;
  }
}

/** Which of the collection's requests this is, by what it asks for. */
export function matchOf(r: Ready, endpoints: readonly Endpoints[] = []): string | null {
  const url = new URL(r.url);
  const body = parse(r.body);
  const found = sepRoute(r.method, url, body, endpoints);
  if (!found) return null;
  const { sep, route } = found;
  const type = url.searchParams.get('type') ?? (body as { type?: string } | null)?.type;
  const who = type === 'sep31-receiver' ? 'receiver' : 'sender';
  if (sep === 'SEP-24' || sep === 'SEP-6') {
    const short = sep === 'SEP-24' ? 'sep24' : 'sep6';
    const transfer = {
      info: `${short}-info`,
      interactive: 'sep24-deposit',
      withdraw: 'sep6-withdraw',
      transaction: `${short}-status`,
    }[route as string];
    return REQUESTS.find((t) => t.id === transfer && t.method === r.method)?.id ?? null;
  }
  const id = {
    toml: 'toml',
    auth: r.method === 'GET' ? 'challenge' : 'token',
    customer: r.method === 'PUT' ? who : `${who}-status`,
    info: sep === 'SEP-38' ? 'quote-info' : 'transfer-info',
    price: 'price',
    quote: r.method === 'POST' ? 'quote' : 'quote-read',
    transactions: 'transfer',
    transaction: 'status',
    'transaction/callback': 'callback',
    payment: 'pay',
  }[route as string];
  return REQUESTS.find((t) => t.id === id && t.method === r.method)?.id ?? null;
}

/** An entry as a draft, to look at, change and send again. */
export function draftFrom(e: Entry): Draft {
  const url = new URL(e.url);
  return {
    method: e.method,
    url: url.origin + url.pathname,
    params: [...url.searchParams].map(([name, value]) => ({ name, value })),
    headers: e.headers.map(([name, value]) => ({ name, value })),
    body: e.body ?? '',
  };
}
