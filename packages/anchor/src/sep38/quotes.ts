import type { Price } from './pricing.ts';

/** The body of POST /quote and GET /quote/:id. */
export interface QuoteBody extends Price {
  id: string;
  expires_at: string;
  sell_asset: string;
  sell_delivery_method?: string;
  buy_asset: string;
  buy_delivery_method?: string;
}

/** A firm quote and who asked for it. Its price never changes, whatever the market does. */
export interface Quote {
  body: QuoteBody;
  /** The SEP-10 subject that requested it. Only that subject can read or use it. */
  sub: string;
  createdAt: number;
  /** `expires_at` in ms, so checks don't reparse it. */
  expiresAt: number;
}

export interface QuoteStore {
  save(quote: Quote): void;
  get(id: string): Quote | undefined;
  /** Oldest first. */
  list(): Quote[];
  clear(): void;
}

export class MemoryQuoteStore implements QuoteStore {
  private quotes = new Map<string, Quote>();

  save(quote: Quote): void {
    this.quotes.set(quote.body.id, quote);
  }

  get(id: string): Quote | undefined {
    return this.quotes.get(id);
  }

  list(): Quote[] {
    return [...this.quotes.values()];
  }

  clear(): void {
    this.quotes.clear();
  }
}

export type UsableQuote = { ok: true; quote: Quote } | { ok: false; status: 400 | 404; error: string };

/**
 * The check SEP-31 makes before it accepts a `quote_id`: the quote exists,
 * belongs to this subject and has not expired. Expired quotes stay readable
 * through GET /quote/:id, as SEP-38 asks; they just can't be used.
 */
export function usableQuote(store: QuoteStore, id: string, sub: string, now: number): UsableQuote {
  const quote = store.get(id);
  if (!quote || quote.sub !== sub) return { ok: false, status: 404, error: `No quote with id ${id}` };
  if (now >= quote.expiresAt) {
    return { ok: false, status: 400, error: `Quote ${id} expired at ${quote.body.expires_at}` };
  }
  return { ok: true, quote };
}
