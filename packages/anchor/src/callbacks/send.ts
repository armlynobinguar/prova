import { signCallback } from './sign.ts';

/** One callback Prova sent, and what came back. */
export interface CallbackRecord {
  id: number;
  /** Which SEP sent it and about what, e.g. SEP-31 transaction tx-1. */
  sep: 'SEP-31' | 'SEP-24' | 'SEP-6';
  subject: string;
  url: string;
  /** The status the callback announced. */
  event: string;
  body: string;
  signature: string;
  at: number;
  /** The receiver's HTTP status, or null when the request failed. */
  responseStatus: number | null;
  error: string | null;
  durationMs: number;
}

export interface CallbackLog {
  add(record: Omit<CallbackRecord, 'id'>): CallbackRecord;
  /** Newest first. */
  list(limit?: number): CallbackRecord[];
  clear(): void;
}

export class MemoryCallbackLog implements CallbackLog {
  private records: CallbackRecord[] = [];
  private next = 1;

  constructor(private readonly max = 1000) {}

  add(record: Omit<CallbackRecord, 'id'>): CallbackRecord {
    const saved = { id: this.next++, ...record };
    this.records.push(saved);
    if (this.records.length > this.max) this.records.shift();
    return saved;
  }

  list(limit = 100): CallbackRecord[] {
    return this.records.slice(-limit).reverse();
  }

  clear(): void {
    this.records = [];
  }
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface SendOptions {
  url: string;
  body: string;
  secret: string;
  sep: CallbackRecord['sep'];
  subject: string;
  event: string;
  log: CallbackLog;
  now: () => number;
  fetch?: Fetch;
  timeoutMs?: number;
}

/**
 * POSTs one signed callback and logs the result. Never throws: a receiver
 * that is down is something to show in the log, not a reason to fail the
 * transaction. Sends `Signature` and the older `X-Stellar-Signature` header.
 */
export async function sendCallback(o: SendOptions): Promise<CallbackRecord> {
  const at = o.now();
  const signature = signCallback(o.secret, o.url, o.body, Math.floor(at / 1000));
  const started = Date.now();
  let responseStatus: number | null = null;
  let error: string | null = null;
  try {
    const res = await (o.fetch ?? fetch)(o.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', signature, 'x-stellar-signature': signature },
      body: o.body,
      signal: AbortSignal.timeout(o.timeoutMs ?? 5000),
    });
    responseStatus = res.status;
    if (!res.ok) error = `The receiver answered ${res.status}`;
  } catch (err) {
    error =
      err instanceof Error && err.name === 'TimeoutError'
        ? `No answer within ${o.timeoutMs ?? 5000} ms`
        : String(err);
  }
  return o.log.add({
    sep: o.sep,
    subject: o.subject,
    url: o.url,
    event: o.event,
    body: o.body,
    signature,
    at,
    responseStatus,
    error,
    durationMs: Date.now() - started,
  });
}
