import { describe, expect, it } from 'vitest';
import { login } from '../src/flow/auth.ts';
import { register } from '../src/flow/customers.ts';
import { discover } from '../src/flow/discover.ts';
import { pay } from '../src/flow/pay.ts';
import { quote } from '../src/flow/quote.ts';
import type { Options } from '../src/flow/session.ts';
import { openTransfer } from '../src/flow/transfer.ts';
import { watch } from '../src/flow/watch.ts';
import { anchorUnderTest } from './anchor.ts';

async function paid(o: { options?: Partial<Options>; deliverySeconds?: number } = {}) {
  const a = anchorUnderTest(o);
  await discover(a.session, a.client);
  await login(a.session, a.client);
  await register(a.session, a.client, 'sender');
  await register(a.session, a.client, 'receiver');
  await quote(a.session, a.client);
  await openTransfer(a.session, a.client);
  await pay(a.session, a.client);
  return a;
}

describe('watch (SEP-31)', () => {
  it('sees a paid transfer complete and what the receiver got', async () => {
    const a = await paid();
    expect(await watch(a.session, a.client)).toMatchObject({
      ok: true,
      summary: /completed: the receiver got .* PHP/,
    });
    expect(a.session.statuses).toEqual(['pending_sender', 'completed']);
  });

  it('follows a slow payout through pending_receiver, on the anchor clock', async () => {
    const a = await paid({ deliverySeconds: 5 });
    const sleep = async () => void a.advance(2);
    expect(await watch(a.session, a.client, { sleep })).toMatchObject({ ok: true });
    expect(a.session.statuses).toEqual(['pending_sender', 'pending_receiver', 'completed']);
  });

  it('reports an error ending with the anchor’s message', async () => {
    const a = await paid({ options: { payment: 'short' } });
    expect(await watch(a.session, a.client)).toMatchObject({
      ok: false,
      error: /ended error/,
      hint: /Paid 99.9999999/,
    });
  });

  it('gives up politely when nothing changes', async () => {
    const a = await paid({ options: { payment: 'no-memo' } });
    expect(await watch(a.session, a.client, { attempts: 3, sleep: async () => {} })).toMatchObject({
      ok: false,
      error: 'Still pending_sender after 3 checks',
    });
  });
});
