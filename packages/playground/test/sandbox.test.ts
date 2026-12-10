import { describe, expect, it } from 'vitest';
import { RecordingClient } from '../src/flow/exchange.ts';
import { Playground } from '../src/flow/runner.ts';
import { sandboxAnchor } from '../src/sandbox/anchor.ts';

describe('sandbox anchor', () => {
  it('walks the whole transfer with no server at all', async () => {
    const { send } = sandboxAnchor('https://useprova.dev');
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const pg = new Playground(new RecordingClient(send), {}, { sleep, intervalMs: 1000 });
    expect(await pg.runAll()).toBe(true);
    expect(pg.session.statuses).toEqual(['pending_sender', 'pending_receiver', 'completed']);
  }, 20_000);

  it('gives every visitor their own anchor and keys', async () => {
    const a = sandboxAnchor('https://useprova.dev');
    const b = sandboxAnchor('https://useprova.dev');
    expect(a.signingKey).not.toBe(b.signingKey);
    const toml = await (await a.send('/.well-known/stellar.toml')).text();
    expect(toml).toContain(`SIGNING_KEY="${a.signingKey}"`);
    expect(toml).toContain('https://useprova.dev/sep31');
  });
});
