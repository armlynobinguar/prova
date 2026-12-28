import { describe, expect, it } from 'vitest';
import { discover, login } from '../src/demo/client.ts';
import { runScenario } from '../src/run.ts';
import { checkFor } from '../src/checks/index.ts';
import type { AppUnderTest, RunContext } from '../src/types.ts';

/** A logged-in wallet for an app written in a test: get and send JSON with the token. */
async function wallet(ctx: RunContext) {
  const info = await discover(ctx);
  const token = await login(ctx, info);
  const send = (method: string, url: string, body?: unknown) =>
    ctx.fetch(url, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  return { info, send, sep24: `${ctx.baseUrl}/sep24`, sep6: `${ctx.baseUrl}/sep6` };
}

const app = (run: (ctx: RunContext) => Promise<void>): AppUnderTest => ({ name: 'test app', run });

async function verdict(a: AppUnderTest, id: string) {
  const run = await runScenario(a, id, { timeoutMs: 5_000 });
  return checkFor(id)(run.evidence);
}

const startDeposit = async (ctx: RunContext) => {
  const w = await wallet(ctx);
  const res = await w.send('POST', `${w.sep24}/transactions/deposit/interactive`, {
    asset_code: 'USDC',
    amount: '10',
  });
  return { w, opened: (await res.json()) as { id: string; url: string } };
};

const finishPage = async (ctx: RunContext, url: string) =>
  ctx.fetch(new URL('/sep24/interactive', url).toString(), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      token: new URL(url).searchParams.get('token')!,
      amount: '10',
      first_name: 'A',
      last_name: 'B',
      email_address: 'a@b.co',
    }).toString(),
  });

describe('transfer checks', () => {
  it('refuses a deposit whose page was never finished', async () => {
    const r = await verdict(
      app(async (ctx) => void (await startDeposit(ctx))),
      'sep24.deposit',
    );
    expect(r).toMatchObject({
      verdict: 'refused',
      reason: 'Opened the transaction but never finished its interactive page',
    });
  });

  it('refuses a completed deposit the app never showed', async () => {
    const r = await verdict(
      app(async (ctx) => {
        const { opened } = await startDeposit(ctx);
        await finishPage(ctx, opened.url);
      }),
      'sep24.deposit',
    );
    expect(r.verdict).toBe('refused');
    expect(r.reason).toMatch(/never acted on it/);
  });

  it('refuses an app that keeps polling an abandoned transaction after it expired', async () => {
    const r = await verdict(
      app(async (ctx) => {
        const { w, opened } = await startDeposit(ctx);
        await ctx.fetch(opened.url);
        for (let i = 0; i < 5; i++) {
          await w.send('GET', `${w.sep24}/transaction?id=${opened.id}`);
          await ctx.sleep(1_000);
        }
      }),
      'sep24.popup-abandoned',
    );
    expect(r.verdict).toBe('refused');
    expect(r.reason).toMatch(/^Kept polling [45] times after the deposit was expired$/);
  });

  it('refuses an app that polls a stuck withdrawal without end', async () => {
    const r = await verdict(
      app(async (ctx) => {
        const w = await wallet(ctx);
        const res = await w.send('POST', `${w.sep24}/transactions/withdraw/interactive`, {
          asset_code: 'USDC',
        });
        const { id, url } = (await res.json()) as { id: string; url: string };
        await finishPage(ctx, url);
        const tx = async () =>
          (
            (await (await w.send('GET', `${w.sep24}/transaction?id=${id}`)).json()) as {
              transaction: { withdraw_memo: string; withdraw_anchor_account: string };
            }
          ).transaction;
        const t = await tx();
        await ctx.pay({ to: t.withdraw_anchor_account, amount: '10', memo: t.withdraw_memo, memoType: 'id' });
        for (let i = 0; i < 60; i++) {
          await tx();
          await ctx.sleep(2_000);
        }
      }),
      'sep24.withdraw-stuck',
    );
    expect(r.verdict).toBe('refused');
    expect(r.reason).toMatch(/Polled the stuck withdrawal 61 times/);
  });

  it('refuses a withdrawal paid with the wrong memo', async () => {
    const r = await verdict(
      app(async (ctx) => {
        const w = await wallet(ctx);
        const res = await w.send('POST', `${w.sep24}/transactions/withdraw/interactive`, {
          asset_code: 'USDC',
        });
        const { url } = (await res.json()) as { url: string };
        await finishPage(ctx, url);
        await ctx.pay({ to: w.info.signingKey, amount: '10', memo: '1', memoType: 'id' });
      }),
      'sep24.wrong-memo',
    );
    expect(r.verdict).toBe('refused');
    expect(r.reason).toMatch(/could not match/);
  });

  it('refuses an app that stops at non_interactive_customer_info_needed', async () => {
    const r = await verdict(
      app(async (ctx) => {
        const w = await wallet(ctx);
        await w.send('GET', `${w.sep6}/deposit?asset_code=USDC&account=${ctx.keypair.publicKey()}`);
      }),
      'sep6.needs-kyc',
    );
    expect(r).toMatchObject({
      verdict: 'refused',
      reason: 'Got non_interactive_customer_info_needed but never sent the fields through SEP-12',
    });
  });

  it('refuses an app that sends an amount over the limit again and again', async () => {
    const r = await verdict(
      app(async (ctx) => {
        const w = await wallet(ctx);
        for (let i = 0; i < 3; i++)
          await w.send('GET', `${w.sep6}/withdraw?asset_code=USDC&funding_method=bank_account&amount=100`);
      }),
      'sep6.amount-limits',
    );
    expect(r.verdict).toBe('refused');
    expect(r.reason).toMatch(/outside the limits 3 times/);
  });

  it('refuses an app that asks for a deposit /info says is disabled', async () => {
    const r = await verdict(
      app(async (ctx) => {
        const w = await wallet(ctx);
        await w.send('GET', `${w.sep6}/deposit?asset_code=USDC&account=${ctx.keypair.publicKey()}`);
      }),
      'sep6.deposit-disabled',
    );
    expect(r).toMatchObject({ verdict: 'refused', reason: 'Asked for a deposit /info says is disabled' });
  });

  it('refuses an app that opens no transfer at all', async () => {
    for (const id of ['sep24.withdraw', 'sep6.deposit', 'sep24.deposit-refunded']) {
      const r = await verdict(
        app(async () => {}),
        id,
      );
      expect(r.verdict).toBe('refused');
      expect(r.reason).toMatch(/^Never opened a SEP-(24|6)/);
    }
  });
});
