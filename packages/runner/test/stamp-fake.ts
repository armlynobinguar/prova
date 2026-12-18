import { Networks, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import type { Fetch } from '../src/stamp/horizon.ts';

/**
 * A testnet Horizon in memory: accounts Friendbot made, and the transactions
 * submitted, readable back by hash. Enough for stamps and their checks.
 */
export function fakeHorizon() {
  const accounts = new Map<string, bigint>();
  const txs = new Map<string, Record<string, unknown>>();
  let ledger = 1000;
  let refuseNext: string | null = null;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const fetch: Fetch = async (url, init) => {
    const u = new URL(url);
    if (u.host === 'friendbot.test') {
      accounts.set(u.searchParams.get('addr')!, 5000n << 32n);
      return json(200, {});
    }
    const account = /^\/accounts\/(\w+)$/.exec(u.pathname)?.[1];
    if (account) {
      const seq = accounts.get(account);
      return seq === undefined ? json(404, {}) : json(200, { sequence: seq.toString() });
    }
    if (u.pathname === '/transactions' && init?.method === 'POST') {
      if (refuseNext) {
        const code = refuseNext;
        refuseNext = null;
        return json(400, { extras: { result_codes: { transaction: code } } });
      }
      const xdr = decodeURIComponent(String(init.body).slice(3));
      const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as Transaction;
      const seq = accounts.get(tx.source);
      if (seq === undefined || BigInt(tx.sequence) !== seq + 1n)
        return json(400, { extras: { result_codes: { transaction: 'tx_bad_seq' } } });
      accounts.set(tx.source, seq + 1n);
      const hash = tx.hash().toString('hex');
      ledger += 1;
      txs.set(hash, {
        hash,
        ledger,
        created_at: new Date(Date.UTC(2026, 11, 18, 7, 0, ledger % 60)).toISOString().replace('.000', ''),
        successful: true,
        source_account: tx.source,
        memo_type: tx.memo.type,
        memo: (tx.memo.value as Buffer).toString('base64'),
      });
      return json(200, { hash, ledger });
    }
    const hash = /^\/transactions\/(\w+)$/.exec(u.pathname)?.[1];
    if (hash) return txs.has(hash) ? json(200, txs.get(hash)) : json(404, {});
    return json(404, {});
  };
  return {
    options: { horizonUrl: 'https://horizon.test', friendbotUrl: 'https://friendbot.test', fetch },
    accounts,
    txs,
    /** Makes the next submission fail with this result code. */
    refuse: (code: string) => (refuseNext = code),
  };
}
