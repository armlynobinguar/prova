/** Horizon for the Stellar testnet, where stamps go. Prova never stamps on the public network. */
export const TESTNET_HORIZON = 'https://horizon-testnet.stellar.org';
export const TESTNET_FRIENDBOT = 'https://friendbot.stellar.org';

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface HorizonOptions {
  horizonUrl?: string;
  friendbotUrl?: string;
  fetch?: Fetch;
  timeoutMs?: number;
}

/** A transaction as Horizon reports it: what a stamp check needs. */
export interface HorizonTransaction {
  hash: string;
  ledger: number;
  createdAt: string;
  successful: boolean;
  sourceAccount: string;
  memoType: string;
  /** Base64 for a hash memo, as Horizon gives it. */
  memo: string | null;
}

/** Horizon said no, or couldn't be reached. The message is for the person stamping. */
export class HorizonError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
  }
}

/**
 * The few Horizon calls a stamp takes, over plain fetch: an account's
 * sequence, Friendbot, submitting a transaction and reading one back.
 */
export class Horizon {
  readonly url: string;
  private readonly friendbot: string;
  private readonly ask: Fetch;
  private readonly timeoutMs: number;

  constructor(o: HorizonOptions = {}) {
    this.url = (o.horizonUrl ?? TESTNET_HORIZON).replace(/\/+$/, '');
    this.friendbot = (o.friendbotUrl ?? TESTNET_FRIENDBOT).replace(/\/+$/, '');
    this.ask = o.fetch ?? ((url, init) => fetch(url, init));
    this.timeoutMs = o.timeoutMs ?? 30_000;
  }

  private async call(url: string, init: RequestInit = {}): Promise<Response> {
    try {
      return await this.ask(url, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (e) {
      const why =
        e instanceof Error && e.name === 'TimeoutError'
          ? `no answer in ${this.timeoutMs / 1000} s`
          : String(e);
      throw new HorizonError(`Couldn’t reach ${new URL(url).host}: ${why}`);
    }
  }

  /** The account's sequence number, or null when the account doesn't exist yet. */
  async sequence(account: string): Promise<string | null> {
    const res = await this.call(`${this.url}/accounts/${account}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new HorizonError(`Horizon answered ${res.status} for the account`, res.status);
    return ((await res.json()) as { sequence: string }).sequence;
  }

  /** Creates and funds a testnet account. */
  async fund(account: string): Promise<void> {
    const res = await this.call(`${this.friendbot}/?addr=${encodeURIComponent(account)}`);
    if (!res.ok)
      throw new HorizonError(`Friendbot answered ${res.status}: the account wasn’t funded`, res.status);
  }

  /** Submits a signed transaction and waits for its ledger. */
  async submit(xdr: string): Promise<{ hash: string; ledger: number }> {
    const res = await this.call(`${this.url}/transactions`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `tx=${encodeURIComponent(xdr)}`,
    });
    const body = (await res.json().catch(() => null)) as {
      hash?: string;
      ledger?: number;
      extras?: { result_codes?: { transaction?: string; operations?: string[] } };
    } | null;
    if (!res.ok || !body?.hash) {
      const codes = body?.extras?.result_codes;
      const why = codes
        ? [codes.transaction, ...(codes.operations ?? [])].filter(Boolean).join(', ')
        : `${res.status}`;
      throw new HorizonError(`Horizon refused the stamp: ${why}`, res.status);
    }
    return { hash: body.hash, ledger: body.ledger ?? 0 };
  }

  /** A transaction by hash, or null when Horizon has none. */
  async transaction(hash: string): Promise<HorizonTransaction | null> {
    const res = await this.call(`${this.url}/transactions/${encodeURIComponent(hash)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new HorizonError(`Horizon answered ${res.status} for the transaction`, res.status);
    const t = (await res.json()) as {
      hash: string;
      ledger: number;
      created_at: string;
      successful: boolean;
      source_account: string;
      memo_type: string;
      memo?: string;
    };
    return {
      hash: t.hash,
      ledger: t.ledger,
      createdAt: t.created_at,
      successful: t.successful,
      sourceAccount: t.source_account,
      memoType: t.memo_type,
      memo: t.memo ?? null,
    };
  }
}

/**
 * Where stamps go, from the environment: testnet unless PROVA_STAMP_HORIZON_URL
 * and PROVA_STAMP_FRIENDBOT_URL point elsewhere, e.g. at a testnet of your own
 * or a fake one in tests.
 */
export function horizonFromEnv(env: Record<string, string | undefined> = process.env): HorizonOptions {
  return {
    ...(env.PROVA_STAMP_HORIZON_URL ? { horizonUrl: env.PROVA_STAMP_HORIZON_URL } : {}),
    ...(env.PROVA_STAMP_FRIENDBOT_URL ? { friendbotUrl: env.PROVA_STAMP_FRIENDBOT_URL } : {}),
  };
}
