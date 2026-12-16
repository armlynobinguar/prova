import { describe, expect, it } from 'vitest';
import { AnchorClient } from '../src/background/anchor.ts';
import { ANCHOR, world } from './world.ts';

const real = () => {
  const { anchor } = world();
  return new AnchorClient(async (input, init) => anchor.app.request(input, init));
};

describe('AnchorClient', () => {
  it('lists, starts and stops a real anchor’s scenarios', async () => {
    const client = real();
    const list = await client.scenarios(ANCHOR);
    expect(list).toMatchObject({ ok: true, active: null });
    expect(list.ok && list.scenarios).toHaveLength(14);
    expect(await client.start(ANCHOR, 'sep12.rejected')).toMatchObject({ active: { id: 'sep12.rejected' } });
    expect(await client.stop(ANCHOR)).toMatchObject({ ok: true, active: null });
  });

  it.each([
    ['nothing listens', () => Promise.reject(new TypeError('Failed to fetch')), 'is it running?'],
    ['it is another site', async () => new Response('<html>'), 'not a Prova anchor'],
    ['it has no such API', async () => new Response('', { status: 404 }), 'not a Prova anchor'],
    ['it breaks', async () => new Response('', { status: 500 }), 'it answered 500'],
  ])('says so when %s', async (_why, answer, words) => {
    const view = await new AnchorClient(answer).scenarios(ANCHOR);
    expect(view).toMatchObject({ ok: false });
    expect(!view.ok && view.error).toContain(words);
  });
});
