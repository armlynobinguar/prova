import { describe, expect, it } from 'vitest';
import { endpointsIn, Tabs, type Storage } from '../src/background/tabs.ts';
import { ANCHOR, call } from './world.ts';

/** Session storage in a Map, slow enough for writes to overlap if nobody stops them. */
function storage(limit = Infinity): Storage & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  const later = () => new Promise((r) => setTimeout(r, 1));
  return {
    data,
    get: async (key) => (await later(), data.has(key) ? { [key]: structuredClone(data.get(key)) } : {}),
    set: async (items) => {
      await later();
      if (JSON.stringify(items).length > limit) throw new Error('QUOTA_BYTES quota exceeded');
      for (const [k, v] of Object.entries(items)) data.set(k, structuredClone(v));
    },
    remove: async (key) => void data.delete(key),
  };
}
const info = () => call({ sep: 'SEP-38', route: 'info', url: `${ANCHOR}/sep38/info` });

describe('Tabs', () => {
  it('loses nothing when calls arrive together, and keeps tabs apart', async () => {
    const tabs = new Tabs(storage());
    await Promise.all([...Array(10)].map(() => tabs.add(1, info())));
    await tabs.add(2, info());
    expect((await tabs.read(1)).calls).toHaveLength(10);
    expect((await tabs.log(2)).calls).toBe(1);
  });

  it('keeps nothing while paused, and the same call once', async () => {
    const tabs = new Tabs(storage());
    const one = info();
    expect(await tabs.add(1, one)).toBe(true);
    expect(await tabs.add(1, one)).toBe(false);
    await tabs.setRecording(1, false);
    expect(await tabs.add(1, info())).toBe(false);
    expect((await tabs.read(1)).calls).toHaveLength(1);
  });

  it('clears the calls but not the switches', async () => {
    const tabs = new Tabs(storage());
    await tabs.add(1, info());
    await tabs.setRouted(1, true);
    await tabs.clear(1);
    expect(await tabs.read(1)).toEqual({ calls: [], recording: true, routed: true });
    expect((await tabs.log(1)).rows).toEqual([]);
  });

  it('forgets a closed tab', async () => {
    const s = storage();
    const tabs = new Tabs(s);
    await tabs.add(1, info());
    await tabs.forget(1);
    expect(s.data.size).toBe(0);
  });

  it('makes room by dropping the oldest calls', async () => {
    const tabs = new Tabs(storage(), 5);
    const all = Array.from({ length: 8 }, info);
    for (const c of all) await tabs.add(1, c);
    const { calls } = await tabs.read(1);
    expect(calls).toHaveLength(5);
    expect(calls.at(-1)?.id).toBe(all.at(-1)?.id);

    const small = new Tabs(storage(1500));
    for (let i = 0; i < 12; i++) await small.add(1, info());
    const kept = (await small.read(1)).calls.length;
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(12);
  });
});

it('remembers the endpoints every stellar.toml named, newest first', () => {
  const toml = (host: string) =>
    call({
      sep: 'SEP-1',
      route: 'toml',
      url: `https://${host}/.well-known/stellar.toml`,
      responseBody: `KYC_SERVER="https://${host}/kyc"`,
    });
  expect(endpointsIn([toml('a.test'), toml('b.test'), info()])).toEqual([
    { kyc: 'https://b.test/kyc' },
    { kyc: 'https://a.test/kyc' },
  ]);
});
