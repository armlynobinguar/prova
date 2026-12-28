import { describe, expect, it } from 'vitest';
import { transferScenarios } from '../src/scenarios/transfers.ts';
import { call } from './helpers.ts';
import { PERSON, transferSetup } from './transfer-helpers.ts';

async function running(id: string) {
  const s = await transferSetup();
  const started = await call(s.app, 'POST', `/_prova/scenarios/${id}/start`, null);
  expect(started.status).toBe(201);
  return s;
}

describe('transfer scenarios', () => {
  const all = transferScenarios();

  it('are 14, in a SEP-24 group and a SEP-6 group, with unique ids', () => {
    expect(all).toHaveLength(14);
    expect(new Set(all.map((s) => s.id)).size).toBe(14);
    expect([...new Set(all.map((s) => s.group))]).toEqual(['Transfers · SEP-24', 'Transfers · SEP-6']);
    for (const s of all) expect(s.id.startsWith(s.code === 'S24' ? 'sep24.' : 'sep6.')).toBe(true);
  });

  it('are listed apart from the 14 core scenarios, and start like them', async () => {
    const s = await transferSetup();
    const body = (await (await s.app.request('/_prova/scenarios')).json()) as {
      scenarios: { id: string }[];
      transfers: { id: string }[];
    };
    expect(body.scenarios).toHaveLength(14);
    expect(body.transfers.map((t) => t.id)).toEqual(all.map((t) => t.id));
  });
});

describe('transfer scenarios on a live anchor', () => {
  it('sep24.popup-abandoned: an incomplete transaction expires after 60 s', async () => {
    const s = await running('sep24.popup-abandoned');
    const { body } = await s.interactive('deposit');
    s.advance(59);
    expect((await s.transaction('sep24', body.id)).status).toBe('incomplete');
    s.advance(1);
    expect((await s.transaction('sep24', body.id)).status).toBe('expired');
  });

  it('sep24.url-expires: the link stops opening after 5 s, a new one works', async () => {
    const s = await running('sep24.url-expires');
    const first = (await s.interactive('deposit')).body;
    s.advance(6);
    expect((await s.app.request(first.url)).status).toBe(403);
    const second = (await s.interactive('deposit')).body;
    expect((await s.app.request(second.url)).status).toBe(200);
  });

  it('sep24.more-info: the page asks for birth date and ID number', async () => {
    const s = await running('sep24.more-info');
    const { body } = await s.interactive('deposit');
    const html = await (await s.submit(s.tokenOf(body.url), { amount: '10', ...PERSON })).text();
    expect(s.stepOf(html)).toBe('more-info');
    expect(html).toContain('name="birth_date"');
    expect(html).toContain('name="id_number"');
  });

  it('sep24.withdraw-stuck: paid, then pending_anchor long past its eta', async () => {
    const s = await running('sep24.withdraw-stuck');
    const { body } = await s.interactive('withdraw');
    await s.submit(s.tokenOf(body.url), { amount: '10', ...PERSON });
    const { withdraw_memo } = await s.transaction('sep24', body.id);
    await s.pay(withdraw_memo!, '10');
    expect(await s.transaction('sep24', body.id)).toMatchObject({ status: 'pending_anchor', status_eta: 60 });
    s.advance(3600);
    expect(await s.transaction('sep24', body.id)).toMatchObject({ status: 'pending_anchor', status_eta: 0 });
  });

  it('sep24.deposit-refunded: the deposit comes back, with refunds', async () => {
    const s = await running('sep24.deposit-refunded');
    const { body } = await s.interactive('deposit');
    await s.submit(s.tokenOf(body.url), { amount: '10', ...PERSON });
    expect(await s.transaction('sep24', body.id)).toMatchObject({
      status: 'refunded',
      refunded: true,
      message: 'The deposit could not be credited and was sent back',
      refunds: { amount_refunded: '10', amount_fee: '0', payments: [{ id_type: 'external', amount: '10' }] },
    });
  });

  it('sep24.wrong-memo: another memo is not matched', async () => {
    const s = await running('sep24.wrong-memo');
    const { body } = await s.interactive('withdraw');
    await s.submit(s.tokenOf(body.url), { amount: '10', ...PERSON });
    expect(await (await s.pay('7', '10')).json()).toMatchObject({ outcome: 'unmatched' });
  });

  it('sep6.needs-kyc: 403 non_interactive_customer_info_needed', async () => {
    const s = await running('sep6.needs-kyc');
    const res = await s.sep6(`deposit?asset_code=USDC&account=${s.client.publicKey()}`);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ type: 'non_interactive_customer_info_needed' });
  });

  it('sep6.kyc-mid-flow: the deposit waits in pending_customer_info_update', async () => {
    const s = await running('sep6.kyc-mid-flow');
    const { id } = (await (
      await s.sep6(`deposit?asset_code=USDC&account=${s.client.publicKey()}`)
    ).json()) as {
      id: string;
    };
    expect(await s.transaction('sep6', id)).toMatchObject({
      status: 'pending_customer_info_update',
      required_customer_info_updates: ['birth_date', 'address'],
    });
  });

  it('sep6.amount-limits: 100 is over the 50 limit', async () => {
    const s = await running('sep6.amount-limits');
    const res = await s.sep6('withdraw?asset_code=USDC&funding_method=bank_account&amount=100');
    expect(res.status).toBe(400);
  });

  it('sep6.deposit-disabled: deposits refused, withdrawals fine', async () => {
    const s = await running('sep6.deposit-disabled');
    expect((await s.sep6(`deposit?asset_code=USDC&account=${s.client.publicKey()}`)).status).toBe(400);
    expect((await s.sep6('withdraw?asset_code=USDC&funding_method=bank_account')).status).toBe(200);
  });

  it('stopping a scenario puts the transfer rules back', async () => {
    const s = await running('sep6.deposit-disabled');
    await call(s.app, 'DELETE', '/_prova/scenarios/active', null);
    expect(s.rules.depositDisabled).toEqual([]);
  });

  it('happy paths need no steps', async () => {
    for (const id of ['sep24.deposit', 'sep24.withdraw', 'sep6.deposit', 'sep6.withdraw']) {
      expect(transferScenarios().find((x) => x.id === id)!.steps).toEqual([]);
    }
  });
});

describe('/_prova/transfers', () => {
  it('lists every transfer with its history, and clears them', async () => {
    const s = await transferSetup();
    await s.interactive('deposit');
    const list = (await (await s.app.request('/_prova/transfers')).json()) as {
      transfers: { sep: string; status: string; history: unknown[] }[];
    };
    expect(list.transfers).toMatchObject([
      { sep: 'SEP-24', status: 'incomplete', history: [{ status: 'incomplete' }] },
    ]);
    expect((await s.app.request('/_prova/transfers', { method: 'DELETE' })).status).toBe(204);
    expect(
      ((await (await s.app.request('/_prova/transfers')).json()) as { transfers: [] }).transfers,
    ).toEqual([]);
  });
});
