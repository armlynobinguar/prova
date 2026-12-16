import { Keypair } from '@stellar/stellar-base';
import { createAnchor, defaultSep31Rules, loadConfig } from '@prova/anchor';
import { Playground, RecordingClient, type Options } from '@prova/playground';
import { judge, type Judged } from '../src/checks/index.ts';
import { Capture } from '../src/page/capture.ts';
import { PageChannel, TO_EXTENSION, TO_PAGE } from '../src/page/channel.ts';
import { hookFetch } from '../src/page/fetch.ts';
import type { SepCall } from '../src/shared/call.ts';
import { IDLE_CONFIG, type PageConfig } from '../src/shared/config.ts';

export const ANCHOR = 'https://acme.prova.test';

/**
 * A page with the extension's hooks in it and a real Prova anchor behind its
 * fetch, all in memory and on one clock. `calls` is what the extension got.
 */
export function world(config: Partial<PageConfig> = {}, options: Partial<Options> = {}) {
  let clock = Date.now();
  const anchorConfig = loadConfig({
    PROVA_PUBLIC_URL: ANCHOR,
    PROVA_SIGNING_SECRET: Keypair.random().secret(),
    PROVA_JWT_SECRET: 'x'.repeat(48),
  });
  const now = () => clock;
  const advance = (seconds: number) => void (clock += seconds * 1000);
  const anchor = createAnchor({
    config: anchorConfig,
    now,
    sep31: defaultSep31Rules({ deliverySeconds: 2 }),
  });

  const page = new EventTarget();
  const calls: SepCall[] = [];
  page.addEventListener(TO_EXTENSION, (e) => {
    const message = JSON.parse((e as CustomEvent<string>).detail) as { type: string; call: SepCall };
    if (message.type === 'call') calls.push(message.call);
    if (message.type === 'hello') queueMicrotask(() => configure(config));
  });
  const configure = (c: Partial<PageConfig>) =>
    page.dispatchEvent(new CustomEvent(TO_PAGE, { detail: JSON.stringify({ ...IDLE_CONFIG, ...c }) }));

  const channel = new PageChannel(page);
  const requested: string[] = [];
  const host = {
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      requested.push(input instanceof Request ? input.url : String(input));
      return input instanceof Request ? anchor.app.request(input) : anchor.app.request(String(input), init);
    }) as typeof fetch,
  };
  hookFetch(host, { capture: new Capture(channel), channel, base: () => `${ANCHOR}/app/`, now });

  const client = new RecordingClient((input, init) => host.fetch(input, init), ANCHOR, now);
  const playground = new Playground(client, options, {
    intervalMs: 2000,
    sleep: async (ms) => advance(ms / 1000),
  });
  return { anchor, advance, now, calls, channel, configure, host, requested, playground };
}

/** Lets the hooks finish reading bodies: they work after the page has its answer. */
export const settle = () => new Promise<void>((r) => setTimeout(r, 20));

/** The checks of the last call to a route, by id. */
export function checksOf(judged: readonly Judged[], route: string, method?: string) {
  const item = judged.findLast((j) => j.call.route === route && (!method || j.call.method === method));
  return Object.fromEntries((item?.checks ?? []).map((c) => [c.id, c]));
}

/** Every failed check in a log, as "route: text". */
export const problems = (calls: readonly SepCall[]) =>
  judge(calls).flatMap((j) =>
    j.checks.filter((c) => c.ok === false).map((c) => `${j.call.route}: ${c.text}`),
  );

let n = 0;
/** A made-up call, for checks that don't need a whole anchor. */
export function call(over: Partial<SepCall> & Pick<SepCall, 'sep' | 'route'>): SepCall {
  return {
    id: `c${++n}`,
    at: 1_000_000 + n * 2000,
    ms: 5,
    method: 'GET',
    url: `${ANCHOR}/x`,
    status: 200,
    bearer: true,
    claims: { sub: 'G1', exp: 9_999_999_999 },
    requestBody: null,
    responseBody: null,
    ...over,
  };
}
