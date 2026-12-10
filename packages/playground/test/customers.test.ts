import { describe, expect, it } from 'vitest';
import { login } from '../src/flow/auth.ts';
import { register } from '../src/flow/customers.ts';
import { discover } from '../src/flow/discover.ts';
import { anchorUnderTest } from './anchor.ts';

async function loggedIn() {
  const a = anchorUnderTest();
  await discover(a.session, a.client);
  await login(a.session, a.client);
  return a;
}

describe('register (SEP-12)', () => {
  it('registers an ACCEPTED sender and receiver and keeps their ids', async () => {
    const { client, session } = await loggedIn();
    expect(await register(session, client, 'sender')).toMatchObject({ ok: true, summary: /ACCEPTED/ });
    expect(await register(session, client, 'receiver')).toMatchObject({ ok: true });
    expect(session.senderId).toBeTruthy();
    expect(session.receiverId).toBeTruthy();
    expect(session.senderId).not.toBe(session.receiverId);
  });

  it('stops on a rejected customer and says why it matters', async () => {
    const { client, session, kyc } = await loggedIn();
    kyc.outcomeByType['sep31-receiver'] = { status: 'REJECTED', message: 'Sanctions list' };
    expect(await register(session, client, 'receiver')).toMatchObject({
      ok: false,
      error: /REJECTED/,
      hint: /Only ACCEPTED/,
    });
  });

  it('lists what is missing when the anchor asks for more', async () => {
    const { client, session, kyc } = await loggedIn();
    kyc.extraRequired['sep31-sender'] = ['mobile_number'];
    expect(await register(session, client, 'sender')).toMatchObject({
      ok: false,
      error: /NEEDS_INFO/,
      hint: /mobile_number/,
    });
  });

  it('needs a token', async () => {
    const { client, session } = anchorUnderTest();
    expect(await register(session, client, 'sender')).toMatchObject({ ok: false, error: 'Log in first' });
  });
});
