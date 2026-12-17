import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Keypair } from '@stellar/stellar-base';
import { createAnchor, loadConfig } from '@prova/anchor';
import { Bench } from '../../src/bench/bench.ts';
import { draftOf, requestById, type Draft } from '../../src/bench/collection.ts';
import type { Entry, Store } from '../../src/bench/history.ts';
import { Scenarios } from '../../src/bench/scenarios.ts';
import { RecordingClient } from '../../src/flow/exchange.ts';
import { Playground } from '../../src/flow/runner.ts';

export const ORIGIN = 'https://acme.prova.test';

/** sessionStorage, as far as the page uses it. */
export function memoryStore(start: Record<string, string> = {}): Store & { all: Map<string, string> } {
  const all = new Map(Object.entries(start));
  return {
    all,
    getItem: (k) => all.get(k) ?? null,
    setItem: (k, v) => void all.set(k, v),
    removeItem: (k) => void all.delete(k),
  };
}

/** A bench over a real Prova anchor in memory, on a clock the test moves. */
export function world(o: { publicUrl?: string; store?: Store | null } = {}) {
  let clock = Date.now();
  const { app, scenarios: engine } = createAnchor({
    config: loadConfig({
      PROVA_PUBLIC_URL: o.publicUrl ?? ORIGIN,
      PROVA_SIGNING_SECRET: Keypair.random().secret(),
      PROVA_JWT_SECRET: 'x'.repeat(48),
      PROVA_DELIVERY_SECONDS: '2',
    }),
    now: () => clock,
  });
  const went: string[] = [];
  const send = async (input: string, init?: RequestInit) => {
    went.push(input);
    return app.request(input, init);
  };
  let n = 0;
  const scenarios = new Scenarios(send, ORIGIN);
  const bench = new Bench({
    send,
    running: () => scenarios.running,
    origin: ORIGIN,
    store: o.store ?? null,
    now: () => clock,
    newId: () => `e${++n}`,
  });
  const client = new RecordingClient(
    (path, init) => send(ORIGIN + path, init),
    '',
    () => clock,
  );
  const guided = new Playground(client, {}, { intervalMs: 1000, sleep: async (ms) => void (clock += ms) });
  bench.begin(guided.session.keypair, guided.session.options, { keepHistory: true });
  client.onExchange((e) => bench.takeGuided(e));

  /** Sends one of the collection's requests, two seconds after the last. */
  const run = async (id: string, change: (d: Draft) => void = () => {}): Promise<Entry> => {
    clock += 2000;
    const t = requestById(id)!;
    const draft = draftOf(t);
    change(draft);
    const sent = await bench.send(draft, id, t.title);
    if ('kind' in sent) throw new Error(`${id} can’t be sent: ${JSON.stringify(sent)}`);
    return sent;
  };
  return {
    bench,
    guided,
    engine,
    scenarios,
    went,
    run,
    advance: (seconds: number) => void (clock += seconds * 1000),
  };
}

/** The same anchor code behind a real port, for code that runs in another process. */
export async function serveAnchor() {
  let handle: (r: Request) => Response | Promise<Response> = () => new Response(null, { status: 503 });
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const request = new Request(`${url}${req.url}`, {
        method: req.method ?? 'GET',
        headers: req.headers as Record<string, string>,
        ...(body.length > 0 ? { body } : {}),
      });
      void Promise.resolve(handle(request)).then(async (answer) => {
        res.writeHead(answer.status, Object.fromEntries(answer.headers));
        res.end(Buffer.from(await answer.arrayBuffer()));
      });
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { app } = createAnchor({
    config: loadConfig({
      PROVA_PUBLIC_URL: url,
      PROVA_SIGNING_SECRET: Keypair.random().secret(),
      PROVA_JWT_SECRET: 'x'.repeat(48),
    }),
  });
  handle = (r) => app.fetch(r);
  return { url, close: () => new Promise<void>((done) => server.close(() => done())) };
}
