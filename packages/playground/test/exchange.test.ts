import { describe, expect, it } from 'vitest';
import { RecordingClient, shortToken, type Exchange } from '../src/flow/exchange.ts';

const echo = async (input: string, init?: RequestInit) =>
  new Response(JSON.stringify({ path: input, method: init?.method, body: init?.body ?? null }), {
    status: 201,
  });

describe('RecordingClient', () => {
  it('records each call with its step, request and response, in order', async () => {
    let t = 1000;
    const client = new RecordingClient(echo, 'http://anchor', () => (t += 5));
    await client.call('quote', 'POST', '/sep38/quote', { token: 'a'.repeat(40), body: { x: 1 } });
    await client.call('quote', 'GET', '/sep38/info');
    const [first, second] = client.exchanges as [Exchange, Exchange];
    expect(first).toMatchObject({
      id: 1,
      step: 'quote',
      method: 'POST',
      path: '/sep38/quote',
      status: 201,
      requestBody: { x: 1 },
      responseBody: { path: 'http://anchor/sep38/quote', method: 'POST', body: '{"x":1}' },
      ms: 5,
    });
    expect(first.headers.authorization).toBe(`Bearer ${shortToken('a'.repeat(40))}`);
    expect(second.id).toBe(2);
    expect(second.requestBody).toBeNull();
  });

  it('sends the full token while showing a short one', async () => {
    let sent = '';
    const client = new RecordingClient(async (_u, init) => {
      sent = (init?.headers as Record<string, string>).authorization!;
      return new Response('{}');
    });
    const token = 'eyJ' + 'x'.repeat(60);
    await client.call('s', 'GET', '/', { token });
    expect(sent).toBe(`Bearer ${token}`);
    expect(client.exchanges[0]!.headers.authorization).toMatch(/…/);
  });

  it('keeps text answers as text, and empty answers as null', async () => {
    const client = new RecordingClient(async (u) =>
      u.endsWith('toml') ? new Response('A="b"') : new Response(null, { status: 204 }),
    );
    expect((await client.call('toml', 'GET', '/x.toml', { text: true })).body).toBe('A="b"');
    expect((await client.call('s', 'DELETE', '/y')).body).toBeNull();
  });

  it('tells listeners about each exchange, until they stop listening', async () => {
    const client = new RecordingClient(echo);
    const seen: number[] = [];
    const stop = client.onExchange((e) => seen.push(e.id));
    await client.call('s', 'GET', '/a');
    stop();
    await client.call('s', 'GET', '/b');
    expect(seen).toEqual([1]);
  });
});

describe('shortToken', () => {
  it('keeps short strings and shortens long ones', () => {
    expect(shortToken('abc')).toBe('abc');
    expect(shortToken('0123456789abcdefghijklmnopqrstuvwxyz')).toBe('0123456789ab…stuvwxyz');
  });
});
