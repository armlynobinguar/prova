import { describe, expect, it } from 'vitest';
import { draftFrom } from '../../src/bench/bench.ts';
import { draftOf, requestById } from '../../src/bench/collection.ts';
import type { Entry } from '../../src/bench/history.ts';
import { ORIGIN, world } from './world.ts';

const bad = (e: Entry) => (e.checks ?? []).filter((c) => c.ok === false).map((c) => c.text);

describe('sending requests by hand', () => {
  it('gets through a whole transfer, each answer filling what the next needs', async () => {
    const w = world();
    const ids = ['toml', 'challenge', 'token', 'sender', 'sender-status', 'receiver', 'receiver-status'];
    ids.push('quote-info', 'price', 'quote', 'quote-read', 'transfer-info', 'transfer', 'pay');
    for (const id of ids) {
      const e = await w.run(id);
      expect(e.status, `${id}: ${e.answer}`).toBeLessThan(300);
      expect(bad(e), id).toEqual([]);
    }
    w.advance(5);
    const last = await w.run('status');
    expect(JSON.parse(last.answer)).toMatchObject({ transaction: { status: 'completed' } });
    expect(last.checks!.find((c) => c.id === 'status')).toMatchObject({ ok: true });
    expect(w.bench.history.entries).toHaveLength(ids.length + 1);
  });

  it('says what is missing, and sends nothing', async () => {
    const w = world();
    const t = requestById('transfer')!;
    expect(await w.bench.send(draftOf(t), t.id, t.title)).toEqual({
      kind: 'missing',
      names: ['transfer_server', 'token', 'sender_id', 'receiver_id', 'quote_id'],
    });
    expect(w.went).toEqual([]);
    expect(w.bench.history.entries).toEqual([]);
  });

  it('sends whatever fills the missing names, in order', async () => {
    const w = world();
    const names = ['transfer_server', 'token', 'sender_id', 'receiver_id', 'quote_id'];
    const ids = ['toml', 'challenge', 'token', 'sender', 'receiver', 'quote-info', 'quote'];
    expect(w.bench.fillersFor(names).map((t) => t.id)).toEqual(ids);
    expect(await w.bench.fillIn(names)).toBeNull();
    expect(w.bench.fillersFor(names)).toEqual([]);
    expect((await w.run('transfer')).status).toBe(201);
  });

  it('stops at the one that fills nothing', async () => {
    const w = world();
    await w.scenarios.choose('sep10.wrong-network');
    expect(await w.bench.fillIn(['sender_id'])).toMatchObject({ requestId: 'challenge', status: 200 });
    expect(w.bench.history.lastOf('token')).toBeUndefined();
  });

  it('never sends to another address', async () => {
    const w = world();
    const draft = {
      ...draftOf(requestById('toml')!),
      url: 'https://testanchor.stellar.org/.well-known/stellar.toml',
    };
    expect(await w.bench.send(draft, 'toml', '')).toEqual({
      kind: 'elsewhere',
      origin: 'https://testanchor.stellar.org',
    });
    expect(w.went).toEqual([]);
  });

  it('keeps going when the anchor can’t be reached', async () => {
    const w = world();
    const t = requestById('toml')!;
    Object.assign(w.bench as unknown as { o: object }, {
      o: { origin: ORIGIN, send: () => Promise.reject(new TypeError('Failed to fetch')) },
    });
    expect(await w.bench.send(draftOf(t), t.id, t.title)).toMatchObject({
      status: 0,
      error: 'Failed to fetch',
    });
  });

  it('finds the broken rule in an edited request', async () => {
    const w = world();
    for (const id of ['toml', 'challenge', 'token', 'quote-info']) await w.run(id);
    const e = await w.run('quote', (d) => (d.body = d.body.replace('"context": "sep31",', '')));
    expect(bad(e)).toEqual(['context is missing: send sep31']);
  });

  it('judges a request before it goes, by the values it would carry', async () => {
    const w = world();
    const token = draftOf(requestById('token')!);
    expect(w.bench.ahead(token)).toMatchObject({ problem: { kind: 'missing' } });
    await w.run('toml');
    await w.run('challenge');
    await w.run('token');
    expect(w.bench.ahead(token)).toMatchObject({
      checks: expect.arrayContaining([expect.objectContaining({ id: 'replay', ok: false })]),
    });
    expect(w.went).toHaveLength(3);
  });

  it('has nothing to say about a request no SEP covers', async () => {
    const w = world();
    const e = await w.run('toml', (d) => (d.url = '{{anchor}}/health'));
    expect(e).toMatchObject({ status: 200, checks: null });
  });

  it('works behind another address than the anchor gives itself', async () => {
    const w = world({ publicUrl: 'http://localhost:8080' });
    await w.run('toml');
    expect(w.bench.vars.value('auth_server')).toBe(`${ORIGIN}/auth`);
    const e = await w.run('challenge');
    expect(e.checks!.find((c) => c.id === 'endpoint')).toMatchObject({ ok: true });
  });
});

describe('secrets', () => {
  it('keeps tokens and signed challenges out of what was sent', async () => {
    const w = world();
    for (const id of ['toml', 'challenge', 'token', 'sender']) await w.run(id);
    const [sender, token] = w.bench.history.entries as [Entry, Entry];
    expect(sender.headers[0]).toEqual(['Authorization', 'Bearer {{token}}']);
    expect(token.body).toContain('{{signed_challenge}}');
    const again = await w.bench.send(draftFrom(sender), 'sender', '');
    expect(again).toMatchObject({ status: 202 });
  });

  it.each(['sep10.wrong-network', 'sep10.bad-signature'])(
    'signs nothing %s hands out, and says why',
    async (id) => {
      const w = world();
      await w.scenarios.choose(id);
      await w.run('toml');
      await w.run('challenge');
      const v = w.bench.vars.get('signed_challenge')!;
      expect(v.value).toBe('');
      expect(v.why).toMatch(
        /^The playground didn’t sign it. The (anchor did not sign|challenge comes from G)/,
      );
    },
  );
});

describe('the guided run', () => {
  it('fills the same history and variables, checks and all', async () => {
    const w = world();
    expect(await w.guided.runAll()).toBe(true);
    const { history, vars } = w.bench;
    expect(history.entries.every((e) => e.guided && bad(e).length === 0)).toBe(true);
    for (const id of [
      'toml',
      'challenge',
      'token',
      'sender',
      'receiver-status',
      'quote',
      'transfer',
      'pay',
      'status',
    ])
      expect(history.lastOf(id), id).toBeDefined();
    expect(history.entries.map((e) => JSON.stringify([e.headers, e.body])).join()).not.toMatch(/eyJ/);
    expect(vars.value('transaction_id')).toBe(w.guided.session.transfer!.id);
    expect(vars.value('token')).toBe(w.guided.session.token);
    // So any request can be sent by hand straight after it.
    expect((await w.run('quote-read')).status).toBe(200);
  });

  it('starts again without the old account’s values', async () => {
    const w = world();
    await w.guided.runAll();
    w.guided.reset({ amount: '25', payout: 'iso4217:MXN' });
    w.bench.begin(w.guided.session.keypair, w.guided.session.options);
    expect(w.bench.history.entries).toEqual([]);
    expect(w.bench.vars.value('token')).toBe('');
    expect(w.bench.vars.value('buy_asset')).toBe('iso4217:MXN');
    expect(w.bench.vars.value('account')).toBe(w.guided.session.keypair.publicKey());
  });
});

describe('scenarios', () => {
  it('lists the anchor’s, runs one and puts things back', async () => {
    const w = world();
    await w.scenarios.refresh();
    expect(w.scenarios.state.list).toHaveLength(14);
    expect(w.scenarios.running).toBeNull();
    await w.scenarios.choose('sep12.rejected');
    expect(w.scenarios.running!.name).toBe('Customer rejected');

    for (const id of ['toml', 'challenge', 'token', 'sender']) await w.run(id);
    const e = await w.run('sender-status');
    expect(JSON.parse(e.answer)).toMatchObject({ status: 'REJECTED' });
    expect(e.checks!.find((c) => c.id === 'status')).toMatchObject({ ok: null });
    expect(e.scenario).toEqual({
      name: 'Customer rejected',
      expect: 'stops the transfer and tells the user why',
    });

    await w.scenarios.choose(null);
    expect(w.scenarios.running).toBeNull();
    expect(JSON.parse((await w.run('sender-status')).answer)).toMatchObject({ status: 'ACCEPTED' });
  });

  it('says when the anchor won’t', async () => {
    const w = world();
    await w.scenarios.choose('no.such');
    expect(w.scenarios.state.problem).toBe('The anchor answered 404');
  });
});

describe('identify', () => {
  it('names a request of the collection, however it was written, and any other by its path', async () => {
    const { bench, run } = world();
    await run('toml');
    const written = { method: 'GET', url: `${ORIGIN}/sep38/info`, params: [], headers: [], body: '' };
    expect(bench.identify(written)).toEqual({ id: 'quote-info', title: 'See what it trades' });
    expect(bench.identify({ ...written, url: `${ORIGIN}/health` })).toEqual({
      id: null,
      title: 'GET /health',
    });
    expect(bench.identify({ ...written, url: '{{nope}}/x' })).toEqual({ id: null, title: 'GET {{nope}}/x' });
  });
});
