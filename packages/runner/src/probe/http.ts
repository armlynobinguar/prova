import type { CallRecord } from '@prova/anchor';
import { redact } from '@prova/checks/token';

/** What came back from one request, as a probe reads it. */
export interface Reply {
  /** 0 when no answer came. */
  status: number;
  headers: Headers;
  text: string;
  /** The body parsed as JSON, or null when it isn't JSON. */
  body: unknown;
  ms: number;
  /** Why no answer came. */
  error: string | null;
  record: CallRecord;
  url: string;
  method: string;
}

export interface SendOptions {
  query?: Record<string, string | undefined>;
  /** Sent as JSON. */
  json?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
}

/** Bodies kept in the evidence are cut to this, as the mock anchor's own records are. */
const MAX_KEPT = 4096;

const cut = (s: string) => (s.length > MAX_KEPT ? `${s.slice(0, MAX_KEPT)}…` : s);

/** A body as the evidence keeps it: tokens without their signature, no secret seeds, cut short. */
export function keep(text: string | null): string | null {
  if (text === null || text === '') return text;
  return cut(redact(text) as string);
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

/**
 * Sends the probes' requests and records each one, with its timing, as a
 * CallRecord: the same shape the mock anchor records, so the dashboard shows a
 * probe's evidence like any run's.
 */
export class ProbeHttp {
  private all: CallRecord[] = [];
  private mark = 0;
  private next = 1;

  constructor(
    private readonly fetcher: typeof fetch,
    private readonly now: () => number,
    private readonly timeoutMs = 15_000,
  ) {}

  /** Every call so far, oldest first. */
  get calls(): readonly CallRecord[] {
    return this.all;
  }

  /** The calls since the last time this was asked: one probe's evidence. */
  take(): CallRecord[] {
    const out = this.all.slice(this.mark);
    this.mark = this.all.length;
    return out;
  }

  /** Keeps something that happened outside a request, like a callback that arrived. */
  note(record: Omit<CallRecord, 'id'>): CallRecord {
    const saved = { id: `p${this.next++}`, ...record };
    this.all.push(saved);
    return saved;
  }

  async send(sep: string, method: string, base: string, o: SendOptions = {}): Promise<Reply> {
    const url = new URL(base);
    for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined) url.searchParams.set(k, v);
    const headers: Record<string, string> = { accept: 'application/json', ...o.headers };
    if (o.token) headers.authorization = `Bearer ${o.token}`;
    const body = o.json === undefined ? null : JSON.stringify(o.json);
    if (body !== null) headers['content-type'] = 'application/json';
    const at = this.now();
    const started = performance.now();
    let status = 0;
    let text = '';
    let error: string | null = null;
    let replyHeaders = new Headers();
    try {
      const res = await this.fetcher(url.href, {
        method,
        headers,
        ...(body !== null ? { body } : {}),
        redirect: 'manual',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      status = res.status;
      replyHeaders = res.headers;
      text = await res.text();
    } catch (e) {
      error =
        e instanceof Error && e.name === 'TimeoutError'
          ? `No answer within ${this.timeoutMs} ms`
          : e instanceof Error
            ? e.message
            : String(e);
    }
    const ms = Math.round(performance.now() - started);
    const record = this.note({
      at,
      method,
      path: url.pathname,
      query: url.search,
      sep,
      status,
      durationMs: ms,
      account: null,
      requestBody: keep(body),
      responseBody: error ? `(no answer: ${error})` : keep(text),
    });
    return {
      status,
      headers: replyHeaders,
      text,
      body: parse(text),
      ms,
      error,
      record,
      url: url.href,
      method,
    };
  }
}

/** The message an anchor's error answer carries. */
export function errorOf(reply: Reply): string | null {
  const body = reply.body as { error?: unknown } | null;
  if (body && typeof body === 'object' && typeof body.error === 'string') return body.error;
  return null;
}

/** One request as a line of evidence: "GET https://a.example/auth?account=G… → 200 in 84 ms". */
export function cite(reply: Reply, withBody = true): string {
  const where = reply.url.length > 160 ? `${reply.url.slice(0, 159)}…` : reply.url;
  const head = reply.error
    ? `${reply.method} ${where} → no answer (${reply.error})`
    : `${reply.method} ${where} → ${reply.status} in ${reply.ms} ms`;
  if (!withBody || reply.error) return head;
  const said = errorOf(reply);
  if (said) return `${head}: “${said.slice(0, 200)}”`;
  return head;
}
