import {
  createAnchor,
  defaultAuthRules,
  loadConfig,
  signCallback,
  type AnchorConfig,
  type AuthRules,
} from '@prova/anchor';
import { Keypair } from '@stellar/stellar-sdk';
import { Inbox } from '../src/probe/inbox.ts';
import type { ProbeOptions } from '../src/probe/run.ts';
import type { ProbeReport } from '../src/probe/types.ts';

/** Each probe's verdict by id, unchecked ones included. */
export const verdicts = (r: ProbeReport): Record<string, string> =>
  Object.fromEntries([
    ...r.results.map((x) => [x.id, x.verdict]),
    ...r.probe.unchecked.map((x) => [x.id, 'unchecked']),
  ]);

export const HOME = 'https://acme.prova.test';
export const HOOKS = 'https://hooks.prova.test/callback';

export interface MockOptions {
  env?: Record<string, string>;
  /** The anchor's clock never moves: challenges and quotes never expire for it. */
  frozen?: boolean;
  auth?: Partial<AuthRules>;
  /** Any bearer token gets swapped for the first one the anchor issued: altered tokens work. */
  anyToken?: boolean;
  /** Callbacks go out without their signature headers. */
  unsignedCallbacks?: boolean;
  /** Callbacks go out signed by a key that isn't SIGNING_KEY. */
  forgedCallbacks?: boolean;
  /** Answers instead of the anchor, for paths it gives. */
  override?: Record<string, () => Response>;
}

/**
 * Prova's own mock anchor, in this process, for the probes to run against with
 * no network. Probes and anchor share a clock that sleeping moves, so waiting
 * out a 15-minute challenge takes no time. Options make it non-compliant on
 * purpose, to prove the probes catch it.
 */
export function mockAnchor(o: MockOptions = {}) {
  let clock = Date.now();
  const start = clock;
  const now = () => clock;
  const config: AnchorConfig = loadConfig({
    PROVA_PUBLIC_URL: HOME,
    PROVA_SIGNING_SECRET: Keypair.random().secret(),
    PROVA_JWT_SECRET: 'x'.repeat(48),
    ...o.env,
  });
  const inbox = new Inbox(HOOKS, now);
  const deliver = async (url: string, init: RequestInit) => {
    if (!url.startsWith(HOOKS)) throw new Error(`no route to ${url}`);
    const headers = new Headers(init.headers);
    if (o.unsignedCallbacks) {
      headers.delete('signature');
      headers.delete('x-stellar-signature');
    }
    if (o.forgedCallbacks) {
      const forged = signCallback(
        Keypair.random().secret(),
        url,
        String(init.body),
        Math.floor(now() / 1000),
      );
      headers.set('signature', forged);
    }
    return inbox.handle(new Request(url, { ...init, headers }));
  };
  const anchor = createAnchor({
    config,
    now: o.frozen ? () => start : now,
    auth: defaultAuthRules({ jwtTtlSeconds: config.jwtTtlSeconds, ...o.auth }),
    fetch: deliver,
  });
  let firstToken: string | null = null;
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.host === 'friendbot.stellar.org') return Response.json({ hash: 'funded' });
    const replaced = o.override?.[url.pathname];
    if (replaced) return replaced();
    let sent = req;
    if (o.anyToken && firstToken && req.headers.has('authorization')) {
      const headers = new Headers(req.headers);
      headers.set('authorization', `Bearer ${firstToken}`);
      sent = new Request(req, { headers });
    }
    const res = await anchor.app.fetch(sent);
    if (url.pathname === '/auth' && req.method === 'POST' && res.status === 200 && !firstToken) {
      firstToken = ((await res.clone().json()) as { token: string }).token;
    }
    return res;
  }) as typeof fetch;
  const options: ProbeOptions = {
    target: HOME,
    fetch: fetcher,
    now,
    sleep: async (ms) => void (clock += ms),
    inbox,
    maxWaitMs: 60 * 60 * 1000,
    callbackWaitMs: 2000,
  };
  return { config, anchor, inbox, options, now, advance: (ms: number) => void (clock += ms) };
}
