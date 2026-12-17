/** One HTTP call to the mock anchor, as Prova recorded it. */
export interface CallRecord {
  id: string;
  /** Milliseconds since epoch when the request arrived. */
  at: number;
  method: string;
  path: string;
  query: string;
  /** Which SEP the path belongs to, e.g. "SEP-10". "other" when unknown. */
  sep: string;
  status: number;
  durationMs: number;
  /** Stellar account from the SEP-10 JWT, when the call was authenticated. */
  account: string | null;
  /** Request body as text, cut to a few kilobytes. */
  requestBody: string | null;
  /** What the anchor answered, cut the same way and without login tokens. Missing from logs kept before this was recorded. */
  responseBody?: string | null;
}

export interface CallStore {
  record(call: CallRecord): void;
  /** Newest first. */
  list(options?: { limit?: number; sep?: string }): CallRecord[];
  clear(): void;
}

/** Keeps the most recent calls in memory. Runs are kept on disk by the runner, evidence and all. */
export class MemoryCallStore implements CallStore {
  private calls: CallRecord[] = [];

  constructor(private readonly capacity = 5000) {}

  record(call: CallRecord): void {
    this.calls.push(call);
    if (this.calls.length > this.capacity) this.calls.splice(0, this.calls.length - this.capacity);
  }

  list(options: { limit?: number; sep?: string } = {}): CallRecord[] {
    const { limit = 100, sep } = options;
    const matching = sep ? this.calls.filter((c) => c.sep === sep) : this.calls;
    return matching.slice(-limit).reverse();
  }

  clear(): void {
    this.calls = [];
  }
}
