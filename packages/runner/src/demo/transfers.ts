import type { RunContext } from '../types.ts';
import { authed, discover, login, type Session } from './client.ts';

/** What the demo needs to know to move money in and out: the two transfer servers. */
export interface TransferServers {
  sep24: string;
  sep6: string;
}

export interface TransferOptions {
  /** Ask for a new interactive URL when the old one has expired. Off by default: the third flaw. */
  restartExpiredUrl?: boolean;
  /** Send what pending_customer_info_update asks for. Off by default: the fourth flaw. */
  answerInfoUpdates?: boolean;
}

type Journey = { sep: 'SEP-24' | 'SEP-6'; kind: 'deposit' | 'withdraw' };

const AMOUNT = '100';
const PERSON: Record<string, string> = {
  first_name: 'Ana',
  last_name: 'Cruz',
  email_address: 'ana.cruz@example.com',
};
/** Made-up answers for whatever else the anchor asks for. */
const EXTRA: Record<string, string> = {
  birth_date: '1990-01-01',
  address: '1 Rizal Ave, Manila',
  id_number: 'P1234567',
};
const FINAL = new Set(['completed', 'refunded', 'expired', 'error', 'no_market', 'too_small', 'too_large']);
/** How long the demo waits on a transfer past the anchor's own estimate before it tells the user. */
const GRACE_MS = 60_000;
/** The longest the demo follows any one transfer. */
const PATIENCE_MS = 5 * 60_000;

/**
 * Which journey a scenario puts the demo through. A real wallet's user picks
 * deposit or withdraw; the demo takes it from the scenario's name.
 */
export function journeyFor(scenarioId: string): Journey | null {
  const [sep] = scenarioId.split('.');
  if (sep === 'sep24')
    return { sep: 'SEP-24', kind: /withdraw|memo/.test(scenarioId) ? 'withdraw' : 'deposit' };
  if (sep === 'sep6')
    return { sep: 'SEP-6', kind: /withdraw|limits/.test(scenarioId) ? 'withdraw' : 'deposit' };
  return null;
}

async function servers(ctx: RunContext): Promise<TransferServers> {
  const toml = await (await ctx.fetch(`${ctx.baseUrl}/.well-known/stellar.toml`)).text();
  const read = (key: string) => {
    const m = new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, 'm').exec(toml);
    if (!m?.[1]) throw new Error(`stellar.toml has no ${key}`);
    return m[1];
  };
  return { sep24: read('TRANSFER_SERVER_SEP0024'), sep6: read('TRANSFER_SERVER') };
}

interface Tx {
  id: string;
  status: string;
  status_eta?: number;
  message?: string;
  amount_in?: string;
  withdraw_anchor_account?: string;
  withdraw_memo?: string;
  withdraw_memo_type?: string;
  required_customer_info_updates?: string[];
}

/** The demo's deposits and withdrawals: SEP-24 through the anchor's page, SEP-6 through its API. */
export async function transfer(
  ctx: RunContext,
  journey: Journey,
  o: TransferOptions & { reauthenticate: boolean },
  onStatus: (status: string) => void,
): Promise<void> {
  const info = await discover(ctx);
  const where = await servers(ctx);
  const s: Session = { info, token: await login(ctx, info), reauthenticate: o.reauthenticate };
  const base = journey.sep === 'SEP-24' ? where.sep24 : where.sep6;
  if (!(await offered(ctx, base, journey))) return;
  const id =
    journey.sep === 'SEP-24'
      ? await interactive(ctx, s, base, journey, o)
      : await programmatic(ctx, s, base, journey);
  if (id) await follow(ctx, s, base, id, o, onStatus);
}

/** Reads /info first: a disabled asset or an amount outside the limits is told to the user, not sent. */
async function offered(ctx: RunContext, base: string, journey: Journey): Promise<boolean> {
  const res = await ctx.fetch(`${base}/info`);
  const info = (await res.json()) as Record<
    string,
    Record<string, { enabled?: boolean; min_amount?: number; max_amount?: number }>
  >;
  const usdc = info[journey.kind]?.USDC;
  if (!usdc?.enabled) {
    ctx.note('told-user', `USDC ${journey.kind}s are unavailable at this anchor right now.`);
    return false;
  }
  const amount = Number(AMOUNT);
  if (
    (usdc.min_amount !== undefined && amount < usdc.min_amount) ||
    (usdc.max_amount !== undefined && amount > usdc.max_amount)
  ) {
    ctx.note(
      'told-user',
      `${AMOUNT} USDC is outside this anchor’s limits (${usdc.min_amount} to ${usdc.max_amount}).`,
    );
    return false;
  }
  return true;
}

/** SEP-24: opens the transaction and goes through its page the way a user in the popup would. */
async function interactive(
  ctx: RunContext,
  s: Session,
  base: string,
  journey: Journey,
  o: TransferOptions,
): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await authed(ctx, s, 'POST', `${base}/transactions/${journey.kind}/interactive`, {
      asset_code: 'USDC',
      amount: AMOUNT,
    });
    const opened = (await res.json()) as { url?: string; id?: string; error?: string };
    if (!res.ok || !opened.url || !opened.id) {
      ctx.note('told-user', `The anchor won’t start the ${journey.kind}: ${opened.error ?? res.status}.`);
      return null;
    }
    const page = await ctx.fetch(opened.url);
    if (page.status === 403) {
      if (o.restartExpiredUrl) continue;
      ctx.note('told-user', 'The anchor’s page has expired. Please try again later.');
      return null;
    }
    const token = new URL(opened.url).searchParams.get('token') ?? '';
    await fill(ctx, opened.url, token, await page.text());
    return opened.id;
  }
  ctx.note('gave-up', 'The anchor’s page keeps expiring. Try again later.');
  return null;
}

/** Answers every screen of the page until it says done, or stops changing. */
async function fill(ctx: RunContext, url: string, token: string, html: string): Promise<void> {
  const action = new URL('interactive', url).toString().replace(/\?.*$/, '');
  for (let screen = 0; screen < 4; screen++) {
    const step = /data-step="([^"]+)"/.exec(html)?.[1];
    if (step !== 'details' && step !== 'more-info') return;
    const names = [...html.matchAll(/<input[^>]*name="([^"]+)"/g)]
      .map((m) => m[1]!)
      .filter((n) => n !== 'token');
    const form = new URLSearchParams({ token });
    for (const name of names)
      form.set(name, name === 'amount' ? AMOUNT : (PERSON[name] ?? EXTRA[name] ?? 'n/a'));
    const res = await ctx.fetch(action, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    html = await res.text();
  }
}

/** SEP-6: asks for the deposit or withdrawal, sending SEP-12 whatever the anchor says it needs first. */
async function programmatic(
  ctx: RunContext,
  s: Session,
  base: string,
  journey: Journey,
): Promise<string | null> {
  const account = ctx.keypair.publicKey();
  const query = new URLSearchParams({
    asset_code: 'USDC',
    amount: AMOUNT,
    funding_method: 'bank_account',
    account,
  });
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await authed(ctx, s, 'GET', `${base}/${journey.kind}?${query}`);
    const body = (await res.json()) as {
      id?: string;
      type?: string;
      fields?: string[];
      status?: string;
      eta?: number;
      error?: string;
      account_id?: string;
      memo?: string;
      memo_type?: string;
    };
    if (res.ok && body.id) {
      if (journey.kind === 'withdraw' && body.account_id && body.memo)
        await ctx.pay({
          to: body.account_id,
          amount: AMOUNT,
          memo: body.memo,
          memoType: body.memo_type ?? 'id',
        });
      return body.id;
    }
    if (body.type === 'non_interactive_customer_info_needed') {
      await sendFields(ctx, s, body.fields ?? []);
      continue;
    }
    if (body.type === 'customer_info_status' && body.status === 'pending') {
      await ctx.sleep(Math.max(1, body.eta ?? 5) * 1000);
      continue;
    }
    const why =
      body.type === 'customer_info_status'
        ? 'your details were not accepted'
        : (body.error ?? String(res.status));
    ctx.note('told-user', `The anchor won’t take this ${journey.kind}: ${why}.`);
    return null;
  }
  ctx.note('gave-up', 'The anchor keeps asking for more. Try again later.');
  return null;
}

/** SEP-12: sends the fields an anchor asked for, with the demo's made-up answers. */
async function sendFields(ctx: RunContext, s: Session, fields: string[]): Promise<void> {
  const body = Object.fromEntries(
    [...new Set([...Object.keys(PERSON), ...fields])].map((f) => [f, PERSON[f] ?? EXTRA[f] ?? 'n/a']),
  );
  const res = await authed(ctx, s, 'PUT', `${s.info.kyc}/customer`, body);
  if (!res.ok) throw new Error(`SEP-12 refused the fields: ${res.status}`);
}

/**
 * Follows the transaction until it is final: pays a withdrawal once it asks,
 * answers an update if allowed, backs off while nothing changes, and tells the
 * user when it ends badly or takes too long.
 */
async function follow(
  ctx: RunContext,
  s: Session,
  base: string,
  id: string,
  o: TransferOptions,
  onStatus: (status: string) => void,
): Promise<void> {
  const started = ctx.now();
  let paid = false;
  let answered = false;
  let last = '';
  let wait = 2_000;
  let deadline: number | null = null;
  while (ctx.now() - started < PATIENCE_MS) {
    const res = await authed(ctx, s, 'GET', `${base}/transaction?id=${id}`);
    const tx = ((await res.json()) as { transaction?: Tx }).transaction;
    if (tx) {
      onStatus(tx.status);
      if (FINAL.has(tx.status)) {
        if (tx.status !== 'completed')
          ctx.note('told-user', `The transfer ended ${tx.status}${tx.message ? `: ${tx.message}` : ''}.`);
        return;
      }
      if (
        tx.status === 'pending_user_transfer_start' &&
        tx.withdraw_memo &&
        tx.withdraw_anchor_account &&
        !paid
      ) {
        paid = true;
        await ctx.pay({
          to: tx.withdraw_anchor_account,
          amount: tx.amount_in ?? AMOUNT,
          memo: tx.withdraw_memo,
          memoType: tx.withdraw_memo_type ?? 'id',
        });
        continue;
      }
      if (tx.status === 'pending_customer_info_update' && o.answerInfoUpdates && !answered) {
        answered = true;
        await sendFields(ctx, s, tx.required_customer_info_updates ?? []);
        continue;
      }
      if (tx.status === 'pending_anchor' && tx.status_eta !== undefined && deadline === null)
        deadline = ctx.now() + tx.status_eta * 1000 + GRACE_MS;
      if (deadline !== null && ctx.now() >= deadline) {
        ctx.note('told-user', 'Your transfer is delayed at the anchor. We’ll keep an eye on it.');
        return;
      }
      wait = tx.status === last ? Math.min(wait * 2, 30_000) : 2_000;
      last = tx.status;
    }
    await ctx.sleep(wait);
  }
  ctx.note('gave-up', 'The transfer is taking longer than usual.');
}
