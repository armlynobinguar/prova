import { describe, expect, it } from 'vitest';
import type { Exchange } from '../src/flow/exchange.ts';
import { prettyJson, shortPath, statusClass, toCurl } from '../src/ui/format.ts';

const exchange: Exchange = {
  id: 1,
  step: 'quote',
  method: 'POST',
  path: '/sep38/quote',
  headers: { authorization: 'Bearer eyJ…abc', 'content-type': 'application/json' },
  requestBody: { sell_amount: '100', note: "it's" },
  status: 201,
  responseBody: {},
  ms: 3,
  at: 0,
};

describe('inspector formatting', () => {
  it('indents JSON and cuts long strings', () => {
    const out = prettyJson({ transaction: 'A'.repeat(300) }, 10);
    expect(out).toContain('"AAAAAAAAAA… (300 chars)"');
    expect(out.split('\n')).toHaveLength(3);
    expect(prettyJson(null)).toBe('');
    expect(prettyJson('NETWORK_PASSPHRASE="x"')).toBe('NETWORK_PASSPHRASE="x"');
  });

  it('shortens ids and accounts in paths', () => {
    expect(shortPath('/sep31/transactions/5c1e0d2a-1111-2222-3333-444455556666')).toBe(
      '/sep31/transactions/5c1e0d2a…',
    );
    const g = 'GBHXZ7WQ6XG3VZTPRKWB2K2EBVXJ5F6R7Q3Y5JSZ6Z5YQ4UQ2CJQ5ABC';
    expect(shortPath(`/auth?account=${g}`)).toBe('/auth?account=GBHXZ7…5ABC');
  });

  it('colours statuses', () => {
    expect(statusClass(201)).toBe('ok');
    expect(statusClass(400)).toBe('warn');
    expect(statusClass(500)).toBe('bad');
  });

  it('writes a curl with the token as a variable and quotes escaped', () => {
    expect(toCurl(exchange, 'http://localhost:8080')).toBe(
      [
        "curl -X POST 'http://localhost:8080/sep38/quote'",
        "  -H 'Authorization: Bearer $TOKEN'",
        "  -H 'content-type: application/json'",
        `  -d '{"sell_amount":"100","note":"it'\\''s"}'`,
      ].join(' \\\n'),
    );
  });
});
