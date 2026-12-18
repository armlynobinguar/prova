import { signCallback } from '@prova/anchor';
import { Keypair } from '@stellar/stellar-sdk';
import type { CallbackProbe, ReceiverCheck } from './types.ts';

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface ReceiverOptions {
  /** The key callbacks are signed with: the SIGNING_KEY your receiver should trust. */
  secret: string;
  fetch?: Fetch;
  now?: () => number;
  timeoutMs?: number;
}

/** How much of each answer to keep. */
const KEEP = 2048;

/** The callback a SEP-31 anchor sends when a payment arrives, with made-up but well-formed values. */
export function sampleCallback(now: number): string {
  const at = new Date(now).toISOString();
  return JSON.stringify({
    transaction: {
      id: 'prova-callback-check',
      status: 'pending_receiver',
      amount_in: '100.00',
      amount_in_asset: 'stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
      amount_out: '5797.12',
      amount_out_asset: 'iso4217:PHP',
      fee_details: {
        total: '0.50',
        asset: 'stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
      },
      started_at: at,
      updated_at: at,
    },
  });
}

interface Plan {
  id: CallbackProbe['id'];
  name: string;
  expect: CallbackProbe['expect'];
  why: string;
  /** The body sent, and the one signed: they differ when it was changed on the way. */
  sign: (nowSeconds: number) => { header: string; sent: string };
}

/**
 * Checks a callback receiver the way a careful one behaves: it takes a callback
 * signed by the anchor, takes the same one again, and refuses one signed by
 * another key, one too old to trust and one changed after it was signed.
 */
export async function checkReceiver(url: string, o: ReceiverOptions): Promise<ReceiverCheck> {
  const target = new URL(url);
  if (target.protocol !== 'http:' && target.protocol !== 'https:')
    throw new Error('The receiver must be an http or https URL');
  const now = o.now ?? Date.now;
  const body = sampleCallback(now());
  const signed = (secret: string, sent: string, t: number) => ({
    header: signCallback(secret, url, body, t),
    sent,
  });
  const other = Keypair.random().secret();
  const plans: Plan[] = [
    {
      id: 'signed',
      name: 'A signed callback',
      expect: '2xx',
      why: 'Signed by the anchor’s key, just now: take it.',
      sign: (t) => signed(o.secret, body, t),
    },
    {
      id: 'repeat',
      name: 'The same callback again',
      expect: '2xx',
      why: 'Anchors retry. Say yes again, and act on it once.',
      sign: (t) => signed(o.secret, body, t),
    },
    {
      id: 'wrong-key',
      name: 'Signed by another key',
      expect: '4xx',
      why: 'Anyone can POST to your receiver. Only the toml’s SIGNING_KEY counts.',
      sign: (t) => signed(other, body, t),
    },
    {
      id: 'stale',
      name: 'Signed ten minutes ago',
      expect: '4xx',
      why: 'An old signature could be a replay. Refuse anything a couple of minutes old.',
      sign: (t) => signed(o.secret, body, t - 600),
    },
    {
      id: 'tampered',
      name: 'Changed after signing',
      expect: '4xx',
      why: 'The signature covers the body. A different body means someone changed it.',
      sign: (t) => signed(o.secret, body.replace('pending_receiver', 'completed'), t),
    },
  ];

  const probes: CallbackProbe[] = [];
  for (const plan of plans) probes.push(await probe(url, plan, Math.floor(now() / 1000), o));
  const struck = probes.filter((p) => p.verdict === 'struck').length;
  return {
    url,
    signingKey: Keypair.fromSecret(o.secret).publicKey(),
    probes,
    struck,
    refused: probes.length - struck,
  };
}

async function probe(url: string, plan: Plan, t: number, o: ReceiverOptions): Promise<CallbackProbe> {
  const { header, sent } = plan.sign(t);
  const headers = { 'content-type': 'application/json', signature: header, 'x-stellar-signature': header };
  const started = Date.now();
  let status: number | null = null;
  let responseBody: string | null = null;
  let error: string | null = null;
  try {
    const res = await (o.fetch ?? fetch)(url, {
      method: 'POST',
      headers,
      body: sent,
      redirect: 'manual',
      signal: AbortSignal.timeout(o.timeoutMs ?? 5000),
    });
    status = res.status;
    responseBody = (await res.text().catch(() => '')).slice(0, KEEP);
  } catch (e) {
    error =
      e instanceof Error && e.name === 'TimeoutError'
        ? `No answer within ${o.timeoutMs ?? 5000} ms`
        : `Couldn’t reach it: ${e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e)}`;
  }
  const ok =
    status !== null &&
    (plan.expect === '2xx' ? status < 300 && status >= 200 : status >= 400 && status < 500);
  return {
    id: plan.id,
    name: plan.name,
    expect: plan.expect,
    why: plan.why,
    verdict: ok ? 'struck' : 'refused',
    reason: reasonFor(plan, status, error),
    status,
    error,
    durationMs: Date.now() - started,
    request: { headers, body: sent },
    responseBody,
  };
}

function reasonFor(plan: Plan, status: number | null, error: string | null): string {
  if (status === null) return error ?? 'No answer';
  const took = plan.expect === '2xx' ? status >= 200 && status < 300 : status >= 400 && status < 500;
  if (took) return plan.expect === '2xx' ? `Took it with ${status}` : `Refused it with ${status}`;
  if (plan.expect === '4xx' && status < 300) return `Took it with ${status}: it should have refused`;
  if (status >= 500) return `Answered ${status}: a receiver should decide, not fail`;
  return `Answered ${status}, expected ${plan.expect}`;
}
