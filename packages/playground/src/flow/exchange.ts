/** One request the playground made and what came back, as the inspector shows it. */
export interface Exchange {
  id: number;
  /** The step that made it, e.g. "auth". */
  step: string;
  method: string;
  path: string;
  /** Request headers worth showing. The token is shortened, never hidden: it's a test token. */
  headers: Record<string, string>;
  requestBody: unknown;
  status: number;
  responseBody: unknown;
  /** The answer as it came, and its headers. */
  raw: string;
  answerHeaders: [string, string][];
  /** The token it carried, whole. Only for what reads it in this page: never shown or kept. */
  token: string | null;
  /** Milliseconds the request took. */
  ms: number;
  at: number;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface CallOptions {
  token?: string | null;
  body?: unknown;
  /** Read the response as text (stellar.toml) instead of JSON. */
  text?: boolean;
}

export interface Reply<T> {
  status: number;
  ok: boolean;
  body: T;
}

/** Shortens a JWT for display: enough to tell two apart. */
export function shortToken(token: string): string {
  return token.length > 24 ? `${token.slice(0, 12)}…${token.slice(-8)}` : token;
}

/**
 * Makes requests to the anchor and keeps a record of each one. The playground
 * never hides a call: everything it does shows up in `exchanges`, in order.
 */
export class RecordingClient {
  readonly exchanges: Exchange[] = [];
  private next = 1;
  private listeners = new Set<(e: Exchange) => void>();

  constructor(
    private readonly fetch: FetchLike,
    private readonly base = '',
    private readonly now: () => number = Date.now,
  ) {}

  /** Calls `fn` with every new exchange. Returns a function that stops it. */
  onExchange(fn: (e: Exchange) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async call<T = unknown>(
    step: string,
    method: string,
    path: string,
    o: CallOptions = {},
  ): Promise<Reply<T>> {
    const headers: Record<string, string> = {};
    const shown: Record<string, string> = {};
    if (o.token) {
      headers.authorization = `Bearer ${o.token}`;
      shown.authorization = `Bearer ${shortToken(o.token)}`;
    }
    if (o.body !== undefined) {
      headers['content-type'] = 'application/json';
      shown['content-type'] = 'application/json';
    }
    const started = this.now();
    const res = await this.fetch(`${this.base}${path}`, {
      method,
      headers,
      ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : {}),
    });
    const raw = await res.text();
    let body: unknown = raw;
    if (!o.text && raw !== '') {
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
    } else if (raw === '') body = null;
    const exchange: Exchange = {
      id: this.next++,
      step,
      method,
      path,
      headers: shown,
      requestBody: o.body ?? null,
      status: res.status,
      responseBody: body,
      raw,
      answerHeaders: [...res.headers],
      token: o.token ?? null,
      ms: this.now() - started,
      at: started,
    };
    this.exchanges.push(exchange);
    for (const l of this.listeners) l(exchange);
    return { status: res.status, ok: res.ok, body: body as T };
  }

  clear(): void {
    this.exchanges.length = 0;
  }
}
