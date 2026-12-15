import { describe, expect, it } from 'vitest';
import { VirtualClock } from '../src/clock.ts';
import { ANCHOR_URL, createHarness } from '../src/harness.ts';

describe('createHarness', () => {
  it('serves a stellar.toml for the run’s anchor', async () => {
    const h = createHarness({ clock: new VirtualClock() });
    const res = await h.app.request(`${ANCHOR_URL}/.well-known/stellar.toml`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(`WEB_AUTH_ENDPOINT="${ANCHOR_URL}/auth"`);
    h.dispose();
  });

  it('gives every run its own keys and stores', async () => {
    const clock = new VirtualClock();
    const a = createHarness({ clock });
    const b = createHarness({ clock });
    expect(a.config.signingSecret).not.toBe(b.config.signingSecret);
    await a.app.request(`${ANCHOR_URL}/.well-known/stellar.toml`);
    expect(a.calls.list()).toHaveLength(1);
    expect(b.calls.list()).toHaveLength(0);
    a.dispose();
    b.dispose();
  });

  it('records calls at virtual time', async () => {
    const clock = new VirtualClock(5_000);
    const h = createHarness({ clock });
    await h.app.request(`${ANCHOR_URL}/sep31/info`);
    expect(h.calls.list()[0]?.at).toBe(5_000);
    h.dispose();
  });
});
