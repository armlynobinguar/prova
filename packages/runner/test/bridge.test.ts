import { describe, expect, it } from 'vitest';
import { bridgeFetch } from '../src/bridge.ts';
import { VirtualClock } from '../src/clock.ts';
import { ANCHOR_URL, createHarness } from '../src/harness.ts';

describe('bridgeFetch', () => {
  it('answers anchor requests from memory', async () => {
    const h = createHarness({ clock: new VirtualClock() });
    const f = bridgeFetch(h.app, ANCHOR_URL);
    const res = await f(`${ANCHOR_URL}/sep31/info`);
    expect(res.status).toBe(200);
    expect(h.calls.list()[0]?.path).toBe('/sep31/info');
    h.dispose();
  });

  it('refuses hosts outside the run', async () => {
    const h = createHarness({ clock: new VirtualClock() });
    const f = bridgeFetch(h.app, ANCHOR_URL);
    await expect(f('https://example.com/')).rejects.toThrow(/outside the Prova run/);
    h.dispose();
  });

  it('lets the runner see each response before the app does', async () => {
    const h = createHarness({ clock: new VirtualClock() });
    const seen: string[] = [];
    const f = bridgeFetch(h.app, ANCHOR_URL, (req, res) => {
      seen.push(`${req.method} ${new URL(req.url).pathname} ${res.status}`);
    });
    const res = await f(`${ANCHOR_URL}/auth`);
    expect(seen).toEqual(['GET /auth 400']);
    expect(res.status).toBe(400);
    h.dispose();
  });
});
