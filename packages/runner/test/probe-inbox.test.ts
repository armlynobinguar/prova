import { describe, expect, it } from 'vitest';
import { Inbox, listen } from '../src/probe/inbox.ts';

describe('Inbox', () => {
  it('keeps a callback with its signature header, by the probe’s clock', async () => {
    const inbox = new Inbox('https://hooks.example/cb', () => 42);
    const res = await inbox.handle(
      new Request('https://hooks.example/cb', {
        method: 'POST',
        headers: { signature: 't=1, s=abc' },
        body: '{"transaction":{}}',
      }),
    );
    expect(res.status).toBe(200);
    expect(inbox.received[0]).toMatchObject({ at: 42, path: '/cb', signature: 't=1, s=abc' });
    expect(await inbox.wait(0, 10)).toBe(inbox.received[0]);
    expect(await inbox.wait(1, 30)).toBeNull();
  });

  it('reads the older X-Stellar-Signature header too', async () => {
    const inbox = new Inbox('https://hooks.example/cb', () => 0);
    await inbox.handle(
      new Request('https://hooks.example/cb', { method: 'POST', headers: { 'x-stellar-signature': 'old' } }),
    );
    expect(inbox.received[0]!.signature).toBe('old');
  });
});

describe('listen', () => {
  it('receives callbacks over http on this machine', async () => {
    const running = await listen({ now: () => 7 });
    try {
      expect(running.inbox.url).toBe(`http://localhost:${running.port}/callback`);
      const res = await fetch(`http://127.0.0.1:${running.port}/callback`, { method: 'POST', body: 'hi' });
      expect(res.status).toBe(200);
      expect((await running.inbox.wait(0, 1000))?.body).toBe('hi');
    } finally {
      await running.close();
    }
  });

  it('gives the anchor the tunnel’s URL when there is one', async () => {
    const running = await listen({ now: () => 0, publicUrl: 'https://abc.trycloudflare.com/cb' });
    await running.close();
    expect(running.inbox.url).toBe('https://abc.trycloudflare.com/cb');
  });
});
