import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A callback the anchor sent to Prova. */
export interface Received {
  /** When it arrived, by the probe's clock (ms). */
  at: number;
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string;
  /** The `Signature` header, or the older `X-Stellar-Signature`, or null when it came unsigned. */
  signature: string | null;
}

/** The largest callback body kept. SEP-31 callbacks are one transaction: a few kilobytes. */
const MAX_BODY = 64 * 1024;

/**
 * Where the anchor's callbacks land. `url` is the address the anchor is given,
 * which is also the host a callback signature covers: a tunnel's public URL
 * when there is one, or the local receiver's own.
 */
export class Inbox {
  readonly received: Received[] = [];

  constructor(
    readonly url: string,
    private readonly now: () => number,
  ) {}

  /** Takes one callback. Answers 200, as a receiver that got it should. */
  async handle(req: Request): Promise<Response> {
    const text = await req.text();
    const headers: Record<string, string> = {};
    req.headers.forEach((v, k) => (headers[k] = v));
    this.keep(req.method, new URL(req.url).pathname, headers, text);
    return new Response(null, { status: 200 });
  }

  keep(method: string, path: string, headers: Record<string, string>, body: string): Received {
    const received: Received = {
      at: this.now(),
      method,
      path,
      headers,
      body: body.slice(0, MAX_BODY),
      signature: headers.signature ?? headers['x-stellar-signature'] ?? null,
    };
    this.received.push(received);
    return received;
  }

  /** The first callback at or after index `from`, waiting up to `timeoutMs` of real time for it. */
  async wait(from: number, timeoutMs: number): Promise<Received | null> {
    const until = Date.now() + timeoutMs;
    for (;;) {
      const found = this.received[from];
      if (found) return found;
      if (Date.now() >= until) return null;
      await new Promise((done) => setTimeout(done, 25));
    }
  }
}

function bodyOf(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export interface Listening {
  inbox: Inbox;
  /** The port the receiver listens on. */
  port: number;
  close: () => Promise<void>;
}

/**
 * Starts a callback receiver on this machine. `publicUrl` is a tunnel to it
 * (ngrok, cloudflared): a testnet anchor can't reach localhost.
 */
export async function listen(o: {
  port?: number;
  publicUrl?: string | null;
  now: () => number;
}): Promise<Listening> {
  let inbox: Inbox | null = null;
  const server = createServer((req, res) => {
    void bodyOf(req).then(
      (body) => {
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k] = v;
        inbox?.keep(req.method ?? 'POST', (req.url ?? '/').split('?')[0]!, headers, body);
        res.writeHead(200).end();
      },
      () => res.writeHead(400).end(),
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(o.port ?? 0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  inbox = new Inbox(o.publicUrl ?? `http://localhost:${port}/callback`, o.now);
  return {
    inbox,
    port,
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}
