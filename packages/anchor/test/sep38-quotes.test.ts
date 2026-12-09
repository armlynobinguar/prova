import { describe, expect, it } from 'vitest';
import { MemoryQuoteStore, usableQuote, type Quote } from '../src/sep38/quotes.ts';

function quote(id: string, expiresAt: number, sub = 'GA'): Quote {
  return {
    sub,
    createdAt: 0,
    expiresAt,
    body: {
      id,
      expires_at: new Date(expiresAt).toISOString(),
      total_price: '1',
      price: '1',
      sell_asset: 'iso4217:USD',
      sell_amount: '1',
      buy_asset: 'stellar:native',
      buy_amount: '1',
      fee: { total: '0', asset: 'iso4217:USD', details: [] },
    },
  };
}

describe('quote store', () => {
  it('saves, gets, lists and clears', () => {
    const store = new MemoryQuoteStore();
    store.save(quote('a', 1));
    store.save(quote('b', 1));
    expect(store.get('a')?.body.id).toBe('a');
    expect(store.list().map((q) => q.body.id)).toEqual(['a', 'b']);
    store.clear();
    expect(store.get('a')).toBeUndefined();
  });
});

describe('usableQuote', () => {
  const store = new MemoryQuoteStore();
  store.save(quote('q', 60_000));

  it('lets the owner use a quote until it expires', () => {
    expect(usableQuote(store, 'q', 'GA', 59_999)).toMatchObject({ ok: true });
  });

  it('refuses it from the moment it expires', () => {
    expect(usableQuote(store, 'q', 'GA', 60_000)).toEqual({
      ok: false,
      status: 400,
      error: 'Quote q expired at 1970-01-01T00:01:00.000Z',
    });
  });

  it('hides it from everyone else', () => {
    expect(usableQuote(store, 'q', 'GB', 0)).toMatchObject({ ok: false, status: 404 });
    expect(usableQuote(store, 'nope', 'GA', 0)).toMatchObject({ ok: false, status: 404 });
  });
});
